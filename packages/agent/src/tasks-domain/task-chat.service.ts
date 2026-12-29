import {
    BadRequestException,
    ForbiddenException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    TaskChatMessageRepository,
    TaskKbMentionRepository,
} from '../database/repositories/task-side.repositories';
import { TaskRepository } from '../database/repositories/task.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { ownershipScopeOf, type OwnershipScope } from '../database/ownership-scope';
import {
    TaskChatMessage,
    type TaskChatAttachmentRef,
    type TaskChatAuthorType,
    type TaskChatMessageParams,
} from '../entities/task-chat-message.entity';
import type { Task, TaskExternalAuthor } from '../entities/task.entity';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { assertTaskChatBody } from './task-chat-body';
import { ChatAuthorNames, chatAuthorNamesFrom } from './task-chat-author-names';
import { TaskMentionPeopleService } from './task-mention-people.service';
import { TaskNotificationService } from './task-notification.service';
import { UserRepository } from '../database/repositories/user.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import { optionalTextWithoutNul } from '../utils/sanitize.util';
import type { AttachedFile } from '../utils/attached-files';
import {
    chatFilesToStore,
    describeChatFiles,
    hasNamedFile,
    readChatUploads,
    type TaskChatAttachmentView,
} from './task-chat-files';
import type { TaskInputUpload } from './task-input-files';
import { AGENT_CHAT_REPLY_DISPATCHER, type AgentChatReplyDispatcher } from './task-dispatcher';
import { RUN_STEERING_PORT, type RunSteeringPort } from './run-steering-port';
import {
    TASK_QUESTION_ANSWER_PORT,
    type TaskQuestionAnswerPort,
} from './task-question-answer-port';
import { isAgentReviewRunScope } from './task-agent-review';
import { RunDispatchGateService } from '../agents/run-dispatch-gate.service';
import { DomainEventPublisher } from '../domain-events/domain-event-publisher.service';
import { toTaskCommentDto } from '../domain-events/domain-event-snapshots';
import { RecordAccessPolicy } from '../record-visibility/record-access-policy.service';
import { INBOX_MAX_REPLY_CHARS } from '@ever-works/contracts';
import { Mission } from '../entities/mission.entity';
import { withTaskTitle } from './task-activity-details';
import { resolveTaskRunBudgetCapCents } from './run-budget-cap';
import { renderTaskThreadPost, taskThreadPost, type TaskThreadPost } from './task-thread-posts';

/**
 * Tasks feature — Phase 13.2.
 *
 * Chat thread on each Task. Posts go through:
 *   1. cross-user 404 guard on the parent Task
 *   2. secret-scan (hard-reject; mirrors Agent files + Task description)
 *   3. body size cap (16 KB — chat is short by intent; bigger artifacts
 *      go via attachments)
 *   4. mention parser — server-side extracts @<slug> + [[kb-doc]] tokens,
 *      validates each against the user's owned Agents/users + KB docs,
 *      and stores the resolved subset on the row (unknown tokens are
 *      stripped so the model never sees a hallucinated reference)
 *   5. KB-mention materialization into `task_kb_mentions` for the
 *      Related panel
 *
 * Edits go through a strict 5-minute window from `createdAt`. Past the
 * window, the API returns 403 (not 400) — the user IS authorized to
 * edit, just not anymore. Mirrors GitHub PR comment behavior.
 */
const EDIT_WINDOW_MS = 5 * 60_000;

const MENTION_RE = /@([a-z0-9-]{1,80})\b/g;
const KB_LINK_RE = /\[\[([^\]]{1,200})\]\]/g;

/** How many of a Task's last messages with files a run can open the files of. */
const OPENABLE_FILE_MESSAGES = 50;

/**
 * A chat message as the Task page lists it, with its author's name when there is one and what is
 * known of its files.
 */
export type NamedTaskChatMessage = TaskChatMessage & {
    authorName?: string;
    authorDeleted?: true;
    attachments?: TaskChatAttachmentView[] | null;
};

export interface ListTaskChatOptions {
    limit?: number;
    offset?: number;
    /** The last `limit` messages of the thread instead of a page from its start. */
    newest?: boolean;
}

export interface PostChatInput {
    taskId: string;
    /**
     * EW-P1-2: `'integration'` when an integration key posts without acting as a user.
     * APW-08 T54: `'system'` for a platform post on a Task with no Agent to speak for it — never
     * reachable from a route (the controllers set the author from the principal).
     */
    authorType: TaskChatAuthorType;
    /** Required for every author type except `'system'`, whose posts carry none. */
    authorId: string | null;
    body: string;
    /** Uploads of the Task's Work. */
    attachments?: TaskChatAttachmentRef[];
    /** EW-P1-2: display attribution for an `'integration'` author (ignored otherwise). */
    externalAuthor?: TaskExternalAuthor | null;
    /**
     * APW-08 T54 (FR-43) — the copy key of a platform post (`deliveryPosts.live`), rendered in the
     * reader's locale. `body` must still carry the pre-rendered English (the fallback).
     */
    messageKey?: string | null;
    /** APW-08 T54 — the values `messageKey`'s copy takes. */
    messageParams?: TaskChatMessageParams | null;
    /**
     * T-3082 — a PERSON typed this message in the Task chat in their own interactive session,
     * so it may answer the question the Task's latest run is parked on. Only the Task chat route
     * sets it (never for a personal API key an MCP client may hold, an integration key, act-as
     * included, or a fleet-run token). Every other `'user'` post — an inbound email filed on
     * the Task, a triage or GitHub event line, a provisioning / upstream note — leaves it unset
     * and is only stored: that text is not the owner's answer and must never resume a run.
     */
    answersParkedQuestion?: boolean;
}

/** `messageKey` column width (migration 1792330000000). */
const MESSAGE_KEY_MAX = 64;
const MESSAGE_KEY_RE = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/;

export interface MentionLookups {
    /** Slugs the user owns — map<slug, agentId>. */
    ownedAgentSlugs?: Map<string, string>;
    /** Usernames the user can mention — map<slug, userId>. */
    knownUserSlugs?: Map<string, string>;
    /** Look the message's names up among the people who may read the Task. */
    mentionPeople?: boolean;
    /** KB doc slugs the user can reach — map<slug, kbDocumentId>. */
    knownKbSlugs?: Map<string, string>;
}

/** What a message tells the Agent it goes to. */
interface SentMessage {
    body: string;
    attachedFiles?: readonly AttachedFile[];
}

/** The ids of the people among a message's mentions. */
function mentionedPeople(mentions: ReadonlyArray<{ type: string; id?: string }>): string[] {
    return mentions.flatMap((mention) => {
        if (mention.type !== 'user' || !mention.id) return [];
        return [mention.id];
    });
}

@Injectable()
export class TaskChatService {
    private readonly logger = new Logger(TaskChatService.name);

    constructor(
        private readonly tasks: TaskRepository,
        private readonly messages: TaskChatMessageRepository,
        private readonly kbMentions: TaskKbMentionRepository,
        @Optional() private readonly activityLog?: ActivityLogService,
        @Optional() private readonly runs?: AgentRunRepository,
        @Optional()
        @Inject(AGENT_CHAT_REPLY_DISPATCHER)
        private readonly chatDispatcher?: AgentChatReplyDispatcher,
        // Run steering (Wave 4 M5) — bound to `RunSteeringService` by the
        // api-side @Global() AgentsModule. Appended LAST + @Optional() so
        // every positional `new TaskChatService(...)` in the specs keeps
        // compiling, and so an install without it behaves exactly as before.
        @Optional()
        @Inject(RUN_STEERING_PORT)
        private readonly steering?: RunSteeringPort,
        // Run orchestration — the SAME concurrency choke point the task
        // fan-out, board run and resume go through. An @agent mention is
        // a dispatch like any other: before this, a chat storm could put
        // unbounded runs on a Work that the board path would have parked.
        // Appended LAST + @Optional() per the positional-spec arity rule;
        // without it the path behaves exactly as it did before.
        @Optional() private readonly dispatchGate?: RunDispatchGateService,
        // Domain events (EW-P1-1 B2) — `task.comment.created` / `.updated`,
        // recorded in the same transaction as the message write. Appended
        // LAST + @Optional (positional-spec arity rule).
        @Optional() private readonly domainEvents?: DomainEventPublisher,
        // Record visibility (EW-P1-3) — anyone who may read a Task may comment on it
        // (spec §4). Appended LAST + @Optional() per the positional-spec arity rule;
        // absent means comments stay owner-only, exactly as before.
        @Optional() private readonly accessPolicy?: RecordAccessPolicy,
        // APW-08 T35 (FR-53, review of #3061) — an @agent mention on a Mission's Task starts a
        // run of that Task like any other, so it carries the Mission's per-run cap too.
        // `Mission` is in TasksDomainModule's `forFeature`. Appended LAST + @Optional()
        // (positional-spec arity rule); absent, a mention run has no cap, as before.
        @Optional()
        @InjectRepository(Mission)
        private readonly missionRows?: Repository<Mission>,
        // A person's chat message answers the run's parked owner question — through the
        // Inbox reply path, bound by the api-side InboxApiModule. Appended LAST +
        // @Optional() (positional-spec arity rule); unbound, a message is only stored.
        @Optional()
        @Inject(TASK_QUESTION_ANSWER_PORT)
        private readonly questionAnswers?: TaskQuestionAnswerPort,
        // The names of comment authors on the Task page. Appended LAST + @Optional()
        // (positional-spec arity rule); unbound, comments are listed without names.
        @Optional() private readonly users?: UserRepository,
        @Optional() private readonly agents?: AgentRepository,
        // Mentioning a person, and telling them. Appended LAST + @Optional() (positional-spec
        // arity rule); unbound, a person's name in a message stays plain text.
        @Optional() private readonly mentionPeople?: TaskMentionPeopleService,
        @Optional() private readonly notifications?: TaskNotificationService,
        // The files of messages. Appended LAST + @Optional() (positional-spec arity rule);
        // unbound, a file is stored and listed by its id alone.
        @Optional() private readonly workUploads?: WorkKnowledgeUploadRepository,
    ) {}

    async list(
        userId: string,
        taskId: string,
        opts: ListTaskChatOptions = {},
        ownershipScope?: OwnershipScope,
    ): Promise<NamedTaskChatMessage[]> {
        const task = await this.requireReadableTask(userId, taskId, ownershipScope);
        const limit = opts.limit ?? 50;
        const messages = opts.newest
            ? await this.messages.findNewestByTaskId(taskId, limit)
            : await this.messages.findByTaskId(taskId, limit, opts.offset ?? 0);
        const named = await this.withAuthorNames(messages);
        return describeChatFiles(named, task, this.workUploads);
    }

    /** The end of a thread, in the order it was written, and how many messages the whole thread has. */
    async listNewest(
        userId: string,
        taskId: string,
        limit: number,
        ownershipScope?: OwnershipScope,
    ): Promise<{ messages: NamedTaskChatMessage[]; total: number }> {
        const opts = { limit, newest: true };
        const messages = await this.list(userId, taskId, opts, ownershipScope);
        const total = await this.messages.countByTaskId(taskId);
        return { messages, total };
    }

    /** The files people sent in the chat of a Task the person may read, newest first. */
    async listChatUploads(
        userId: string,
        taskId: string,
        ownershipScope?: OwnershipScope,
    ): Promise<TaskInputUpload[]> {
        const task = await this.requireReadableTask(userId, taskId, ownershipScope);
        if (!task.workId || !this.workUploads) return [];
        const messages = await this.messages.findNewestWithAttachments(
            task.id,
            OPENABLE_FILE_MESSAGES,
        );
        return readChatUploads(messages, task, this.workUploads);
    }

    /**
     * The messages, each with `authorName` when the app has a name to show for its author:
     * a person's display name, else their username, never an e-mail address, or an Agent's
     * name. `authorDeleted` marks an author the account no longer has.
     */
    async withAuthorNames(messages: TaskChatMessage[]): Promise<NamedTaskChatMessage[]> {
        const names = chatAuthorNamesFrom(this.users, this.agents);
        const named: NamedTaskChatMessage[] = [];
        for (const message of messages) {
            named.push(await this.withAuthorName(message, names));
        }
        return named;
    }

    private async withOwnAuthorName(message: TaskChatMessage): Promise<NamedTaskChatMessage> {
        const [named] = await this.withAuthorNames([message]);
        return named;
    }

    private async withOwnFiles(message: TaskChatMessage, task: Task): Promise<TaskChatMessage> {
        const [described] = await describeChatFiles([message], task, this.workUploads);
        return described;
    }

    private async withAuthorName(
        message: TaskChatMessage,
        names: ChatAuthorNames,
    ): Promise<NamedTaskChatMessage> {
        const authorName = await names.nameOf(message.authorType, message.authorId);
        if (authorName) {
            return { ...message, authorName };
        }
        const deleted = await names.isGone(message.authorType, message.authorId);
        if (deleted) {
            return { ...message, authorDeleted: true };
        }
        return message;
    }

    async post(
        userId: string,
        input: PostChatInput,
        requestedLookups: MentionLookups = {},
        ownershipScope?: OwnershipScope,
    ): Promise<NamedTaskChatMessage> {
        const { task, owned } = await this.resolveReadableTask(
            userId,
            input.taskId,
            ownershipScope,
        );
        const body = optionalTextWithoutNul(input.body);
        const attachments = await chatFilesToStore(input.attachments, task, this.workUploads);
        this.assertBody(body, attachments);
        const authorId = input.authorType === 'system' ? (input.authorId ?? null) : input.authorId;
        if (!authorId && input.authorType !== 'system') {
            throw new BadRequestException('A chat message needs an author.');
        }
        const messageKey = this.normalizeMessageKey(input.messageKey);

        const lookups = await this.withPeople(requestedLookups, body, task, userId);
        const mentions = this.parseMentions(body, lookups);

        const data: Partial<TaskChatMessage> = {
            taskId: task.id,
            authorType: input.authorType,
            authorId,
            body,
            // APW-08 T54 — a keyed platform post; params only travel with a key.
            messageKey,
            messageParams:
                messageKey && input.messageParams && Object.keys(input.messageParams).length > 0
                    ? input.messageParams
                    : null,
            mentions: mentions.records.length > 0 ? mentions.records : null,
            attachments,
            externalAuthor:
                input.authorType === 'integration' && input.externalAuthor
                    ? input.externalAuthor
                    : null,
        };
        // APW-08 T54 (lead review of #3033) — a `system` post (a delivery-chain progress line on a
        // Task with no Agent) lives in the Task thread ONLY: no `task.comment.created` domain /
        // integration event (the Integration API's comment DTO carries a real author, and the
        // Gauzy plugin expects one) and no "commented" Activity row (the chain's own `app_change`
        // rows already record each state, so watchers are not told twice). Every other author
        // type is written exactly as before.
        const threadOnly = input.authorType === 'system';
        const publisher = threadOnly ? undefined : this.domainEvents;
        const row = publisher
            ? await publisher.transaction(async (manager) => {
                  const created = await this.messages.create(data, manager);
                  await publisher.child(
                      manager,
                      'task',
                      task.id,
                      'task.comment.created',
                      toTaskCommentDto(created, task.organizationId) as unknown as Record<
                          string,
                          unknown
                      >,
                      {
                          changedFields: ['comments'],
                          actor:
                              input.authorType === 'agent'
                                  ? { type: 'agent', id: authorId as string, label: null }
                                  : undefined,
                      },
                  );
                  return created;
              })
            : await this.messages.create(data);

        // Materialize KB mentions for the Related panel — dedupe on
        // (taskId, kbDocumentId).
        for (const kbDocumentId of mentions.kbDocIds) {
            try {
                await this.kbMentions.add(task.id, kbDocumentId);
            } catch {
                // Unique violation — already linked. Safe to swallow.
            }
        }

        if (!threadOnly) {
            await this.logActivity({
                userId,
                taskId: task.id,
                scope: ownershipScopeOf(task),
                actionType: ActivityActionType.TASK_COMMENTED,
                title: task.title,
                details: {
                    messageId: row.id,
                    mentions: mentions.records.map((m) => m.slug ?? m.id ?? null),
                },
            });
        }
        if (input.authorType === 'user') {
            this.tellMentionedPeople(task, row.id, userId, mentionedPeople(mentions.records));
        }

        // Phase 15.4 dispatch hook: for every @agent mention that
        // resolved, fan out an agent-chat-reply Trigger.dev run. Dedup
        // key is `${taskId}:${agentId}:${messageId}` — T6 chat-dedup
        // posture also enforced inside the trigger via
        // findInFlightForTaskAgent.
        //
        // Run steering (Wave 4 M5) adds ONE routing rule ahead of that, and
        // changes nothing else: if the mentioned agent already has a LIVE run
        // on this Task, the message is injected into that run instead of
        // spawning a second one — "queue user messages while the agent is
        // streaming" is the UX contract, and a Task chat is the steering
        // channel. No live run ⇒ today's behaviour, unchanged. Extension, not
        // replacement.
        // Record visibility (EW-P1-3): a reader who does not own the Task may comment,
        // but their @agent mentions only stay on the message — they never start a run
        // on somebody else's Task (no spend, no agent work in their repository).
        //
        // A person's message on a Task whose run is parked on an owner question is the
        // answer to it, and that comes BEFORE the mention routing: the answer resumes the
        // asking run, so a second chat-reply run for the same agent must not start.
        // Only a message the Task chat route marked as a person's own (`answersParkedQuestion`):
        // `authorType: 'user'` alone also covers platform and external posts made in the
        // owner's name (inbound email, triage, event lines), which must never answer.
        const described = await this.withOwnFiles(row, task);
        const attachedFiles = described.attachments ?? undefined;
        const answeredBy =
            owned && input.authorType === 'user' && input.answersParkedQuestion === true
                ? await this.tryAnswerParkedQuestion(
                      userId,
                      task.id,
                      { body, attachedFiles },
                      mentions,
                      lookups,
                  )
                : null;
        if (this.chatDispatcher && owned) {
            const agentMentions = mentions.records.filter(
                (m): m is { type: 'agent'; id: string; slug?: string } =>
                    m.type === 'agent' && typeof m.id === 'string' && m.id !== answeredBy,
            );
            for (const mention of agentMentions) {
                const dedupKey = `${task.id}:${mention.id}:${row.id}`;
                void (async () => {
                    if (
                        await this.trySteerLiveRun(
                            task.id,
                            mention.id,
                            userId,
                            { body, attachedFiles },
                            ownershipScopeOf(task),
                        )
                    ) {
                        return;
                    }
                    let run: { id: string } | null = null;
                    try {
                        const budgetCapCents = await resolveTaskRunBudgetCapCents(
                            this.missionRows,
                            task,
                            undefined,
                            this.logger,
                        );
                        // Run orchestration — admit + reserve as ONE
                        // critical section, exactly like the task fan-out.
                        // Over-limit parks the row (queuedReason set, no
                        // enqueue); `RunDispatchGateService.drainForWork`
                        // promotes it back onto the CHAT path when a slot
                        // frees, carrying `chatMessageId` so the agent
                        // still replies to the message it was mentioned in.
                        const reserve = async (verdict: {
                            admitted: boolean;
                            queuedReason?: string;
                        }): Promise<void> => {
                            run = this.runs
                                ? await this.runs.createQueued({
                                      agentId: mention.id,
                                      userId,
                                      triggerKind: 'chat',
                                      taskId: task.id,
                                      chatMessageId: row.id,
                                      // Wave 4 M1 — workId denorm at creation so
                                      // chat-triggered runs count toward (and show
                                      // under) their Work like task runs do.
                                      workId: task.workId ?? null,
                                      tenantId: task.tenantId ?? null,
                                      organizationId: task.organizationId ?? null,
                                      queuedReason: verdict.admitted
                                          ? null
                                          : (verdict.queuedReason ?? null),
                                      ...(budgetCapCents !== null ? { budgetCapCents } : {}),
                                  })
                                : null;
                        };
                        let admission: { admitted: boolean; queuedReason?: string } = {
                            admitted: true,
                        };
                        if (this.dispatchGate) {
                            try {
                                admission = await this.dispatchGate.admit(
                                    {
                                        userId,
                                        workId: task.workId ?? null,
                                        organizationId: task.organizationId ?? null,
                                    },
                                    reserve,
                                );
                            } catch (gateErr) {
                                // Fail-open: a broken safety valve must
                                // never swallow a user's @mention.
                                this.logger.warn(
                                    `Dispatch gate admit failed for chat message ${row.id} — failing open: ${gateErr}`,
                                );
                            }
                            if (!run) await reserve(admission);
                        } else {
                            await reserve(admission);
                        }
                        // TypeScript's control-flow analysis cannot see the
                        // assignment that happens inside `reserve`, so it
                        // still believes `run` is the `null` it was
                        // initialised to. Re-widen to the declared type.
                        run = run as { id: string } | null;
                        if (!admission.admitted) {
                            this.logger.log(
                                `Chat reply for agent ${mention.id} on task ${task.id} parked by dispatch gate (${admission.queuedReason}).`,
                            );
                            return;
                        }
                        const handle = await this.chatDispatcher!.enqueue({
                            agentId: mention.id,
                            userId,
                            taskId: task.id,
                            triggeringMessageId: row.id,
                            dedupKey,
                            runId: run?.id,
                        });
                        // Stamp the Trigger.dev id so a cancel arriving before
                        // the worker starts can still reach the remote run.
                        // Swallowed separately so a stamp failure cannot reach
                        // the catch below and mark a successfully-dispatched
                        // run as dispatch-failed.
                        if (run && handle?.runId) {
                            // try/catch, not .catch() — a synchronous throw
                            // would escape before .catch() could attach and
                            // mark a dispatched run as dispatch-failed.
                            try {
                                await this.runs?.setTriggerRunId(run.id, handle.runId);
                            } catch (stampErr) {
                                this.logger.warn(
                                    `Failed to stamp triggerRunId on AgentRun ${run.id}: ${stampErr}`,
                                );
                            }
                        }
                    } catch (err) {
                        const message = err instanceof Error ? err.message : String(err);
                        this.logger.warn(
                            `Failed to dispatch agent-chat-reply for ${mention.id}: ${message}`,
                        );
                        if (run) {
                            try {
                                await this.runs?.markDispatchFailed(
                                    run.id,
                                    `dispatch-failed: ${message}`,
                                );
                            } catch (failErr) {
                                this.logger.warn(
                                    `Failed to mark orphan AgentRun ${run.id} failed: ${failErr}`,
                                );
                            }
                        }
                    }
                })().catch((err) =>
                    // Belt-and-braces: everything above is already inside a
                    // try/catch, but this IIFE is fire-and-forget, so anything
                    // that still escapes (e.g. a throwing logger) would become an
                    // unhandled rejection — process-fatal on Node >= 15. The
                    // sibling fan-out in task-transition.service.ts is guarded the
                    // same way.
                    this.logger.warn(
                        `Agent chat-reply fan-out failed for message ${row.id}: ${err}`,
                    ),
                );
            }
        }
        return this.withOwnAuthorName(described);
    }

    async edit(
        userId: string,
        messageId: string,
        newBody: string,
        lookups: MentionLookups = {},
        ownershipScope?: OwnershipScope,
        // Integration API v1 (EW-P1-4): an integration edits the comments IT
        // wrote (`authorType: 'integration'`, author = its key) with no edit
        // window. Appended LAST; absent, the rules below are unchanged.
        integrationAuthorId?: string,
    ): Promise<NamedTaskChatMessage> {
        const msg = await this.messages.findById(messageId);
        if (!msg) throw new NotFoundException(`Chat message ${messageId} not found.`);

        const ownedTask = await this.requireReadableTask(userId, msg.taskId, ownershipScope);
        if (integrationAuthorId !== undefined) {
            if (msg.authorType !== 'integration' || msg.authorId !== integrationAuthorId) {
                throw new ForbiddenException('Only the original author can edit this message.');
            }
            return this.applyEdit(msg, ownedTask, newBody, lookups);
        }

        // Authorship — only the original author can edit (when author
        // is a user; agent-authored messages are not user-editable).
        if (msg.authorType !== 'user' || msg.authorId !== userId) {
            throw new ForbiddenException('Only the original author can edit this message.');
        }

        // 5-minute edit window.
        const age = Date.now() - new Date(msg.createdAt).getTime();
        if (age > EDIT_WINDOW_MS) {
            throw new ForbiddenException('Edit window has expired (5 minutes).');
        }

        return this.applyEdit(msg, ownedTask, newBody, lookups);
    }

    private async applyEdit(
        msg: TaskChatMessage,
        ownedTask: Task,
        newBody: string,
        lookups: MentionLookups,
    ): Promise<NamedTaskChatMessage> {
        const messageId = msg.id;
        const body = optionalTextWithoutNul(newBody);
        this.assertBody(body, msg.attachments);

        // Review-fix I3: re-parse mentions on edit AND persist the
        // updated `mentions` JSON column + refresh `task_kb_mentions`.
        // The previous version called parseMentions and discarded the
        // result, defeating the "keeps materialized references honest"
        // intent.
        const known = await this.withPeople(lookups, body, ownedTask, msg.authorId);
        const reparsed = this.parseMentions(body, known);

        const nextMentions = reparsed.records.length > 0 ? reparsed.records : null;
        const publisher = this.domainEvents;
        if (publisher) {
            await publisher.transaction(async (manager) => {
                await this.messages.updateBodyAndMentions(messageId, body, nextMentions, manager);
                const updated = await manager
                    .getRepository(TaskChatMessage)
                    .findOne({ where: { id: messageId } });
                if (updated) {
                    await publisher.child(
                        manager,
                        'task',
                        msg.taskId,
                        'task.comment.updated',
                        toTaskCommentDto(updated, ownedTask.organizationId) as unknown as Record<
                            string,
                            unknown
                        >,
                        { changedFields: ['comments'], previous: { body: msg.body } },
                    );
                }
            });
        } else {
            await this.messages.updateBodyAndMentions(messageId, body, nextMentions);
        }

        // Re-materialize KB mentions. We do NOT delete prior rows —
        // `task_kb_mentions` is task-scoped (not message-scoped), so
        // removing a KB link from this message doesn't necessarily
        // orphan the Task-level link. Just additively insert anything
        // new; unique-violation swallowed for already-linked docs.
        for (const kbDocumentId of reparsed.kbDocIds) {
            try {
                await this.kbMentions.add(msg.taskId, kbDocumentId);
            } catch {
                // Unique violation — already linked.
            }
        }

        if (msg.authorType === 'user' && msg.authorId) {
            const before = new Set(mentionedPeople(msg.mentions ?? []));
            const added = mentionedPeople(reparsed.records).filter((id) => !before.has(id));
            this.tellMentionedPeople(ownedTask, messageId, msg.authorId, added);
        }

        const refreshed = await this.messages.findById(messageId);
        if (!refreshed) throw new NotFoundException(`Chat message ${messageId} vanished.`);
        const described = await this.withOwnFiles(refreshed, ownedTask);
        return this.withOwnAuthorName(described);
    }

    /**
     * Integration API v1 (EW-P1-4): delete a comment. Only its author may: the
     * integration key that wrote it (`integrationAuthorId`), or else the user
     * who wrote it. No time window — the 5-minute window is an edit rule.
     * Records `task.comment.deleted` (the comment as it was, plus
     * `deleted: true`) in the same transaction as the delete.
     */
    async remove(
        userId: string,
        messageId: string,
        ownershipScope?: OwnershipScope,
        integrationAuthorId?: string,
    ): Promise<void> {
        const msg = await this.messages.findById(messageId);
        if (!msg) throw new NotFoundException(`Chat message ${messageId} not found.`);

        const ownedTask = await this.requireReadableTask(userId, msg.taskId, ownershipScope);
        const isAuthor =
            integrationAuthorId !== undefined
                ? msg.authorType === 'integration' && msg.authorId === integrationAuthorId
                : msg.authorType === 'user' && msg.authorId === userId;
        if (!isAuthor) {
            throw new ForbiddenException('Only the original author can delete this message.');
        }

        const publisher = this.domainEvents;
        if (!publisher) {
            await this.messages.delete(messageId);
            return;
        }
        await publisher.transaction(async (manager) => {
            await publisher.child(
                manager,
                'task',
                msg.taskId,
                'task.comment.deleted',
                {
                    ...toTaskCommentDto(msg, ownedTask.organizationId),
                    deleted: true,
                } as unknown as Record<string, unknown>,
                { changedFields: ['comments'] },
            );
            await this.messages.delete(messageId, manager);
        });
    }

    /**
     * Parse `@<slug>` and `[[kb-slug]]` tokens against the supplied
     * lookup maps. Unknown tokens are dropped from the result — the
     * model never sees a hallucinated reference. Exposed for tests.
     */
    parseMentions(
        body: string,
        lookups: MentionLookups,
    ): {
        records: Array<{ type: 'user' | 'agent' | 'kb'; id?: string; slug?: string }>;
        kbDocIds: string[];
    } {
        const records: Array<{ type: 'user' | 'agent' | 'kb'; id?: string; slug?: string }> = [];
        const kbDocIds: string[] = [];

        const seen = new Set<string>();
        for (const match of body.matchAll(MENTION_RE)) {
            const slug = match[1];
            const key = `m:${slug}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const agentId = lookups.ownedAgentSlugs?.get(slug);
            if (agentId) {
                records.push({ type: 'agent', id: agentId, slug });
                continue;
            }
            const userId = lookups.knownUserSlugs?.get(slug);
            if (userId) {
                records.push({ type: 'user', id: userId, slug });
                continue;
            }
            // Unknown — drop silently (T6 mitigation).
        }

        for (const match of body.matchAll(KB_LINK_RE)) {
            const slug = match[1].trim();
            const key = `k:${slug}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const docId = lookups.knownKbSlugs?.get(slug);
            if (docId) {
                records.push({ type: 'kb', id: docId, slug });
                kbDocIds.push(docId);
            }
            // Unknown — drop silently.
        }

        return { records, kbDocIds };
    }

    // ── internals ─────────────────────────────────────────────────

    /**
     * The lookups with the people `body` names, when the caller may mention people. For the
     * Task's owner a short name shared by an Agent and a person reaches the Agent; an Agent of
     * anybody else starts no run here, so for them it reaches the person. A failed read leaves
     * the names as plain text: it must never lose the message.
     */
    private async withPeople(
        lookups: MentionLookups,
        body: string,
        task: Task,
        writerId: string | null,
    ): Promise<MentionLookups> {
        if (!lookups.mentionPeople || !this.mentionPeople) return lookups;
        const agents = [...(lookups.ownedAgentSlugs ?? [])];
        const agentsGoFirst = task.userId === writerId;
        const taken = agentsGoFirst ? lookups.ownedAgentSlugs : undefined;
        try {
            const knownUserSlugs = await this.mentionPeople.mentionedIn(body, task, taken);
            const ownedAgentSlugs = new Map(agents.filter(([slug]) => !knownUserSlugs.has(slug)));
            return { ...lookups, ownedAgentSlugs, knownUserSlugs };
        } catch (err) {
            this.logger.warn(`Task ${task.id}: the people mentioned could not be read: ${err}`);
            return lookups;
        }
    }

    /** Tell each person a message mentions, never its author. */
    private tellMentionedPeople(
        task: Task,
        messageId: string,
        authorId: string,
        personIds: string[],
    ): void {
        const recipients = personIds.filter((id) => id !== authorId);
        if (recipients.length === 0) return;
        void this.notifications
            ?.emit(
                'task_mentioned',
                {
                    taskId: task.id,
                    taskSlug: task.slug,
                    taskTitle: task.title,
                    actorUserId: authorId,
                    extra: { messageId },
                },
                recipients,
            )
            .catch((err) =>
                this.logger.warn(`Task ${task.id}: a mention could not be sent: ${err}`),
            );
    }

    /**
     * A person's chat message as the answer to the Task's parked owner question.
     *
     * Offered to the answer port, which applies every rule (the poster owns the
     * question, a live or review run is left alone, an already-answered question is
     * left alone, a message that addresses only another agent is left alone) and
     * answers through the Inbox reply path. The message itself is already stored.
     *
     * Returns the id of the agent whose run took the answer (the caller then does not
     * start a second run for it), or `null` — nothing answered, or answered but no run
     * took it, so today's mention routing still applies. Posts ONE system line saying
     * what happened. Never throws: a failure here must not lose the message.
     */
    private async tryAnswerParkedQuestion(
        userId: string,
        taskId: string,
        message: SentMessage,
        mentions: ReturnType<TaskChatService['parseMentions']>,
        lookups: MentionLookups,
    ): Promise<string | null> {
        if (!this.questionAnswers) return null;
        try {
            const outcome = await this.questionAnswers.answerParkedQuestion({
                taskId,
                userId,
                text: message.body,
                attachedFiles: message.attachedFiles,
                mentionedAgentIds: mentions.records
                    .filter((m) => m.type === 'agent' && typeof m.id === 'string')
                    .map((m) => m.id as string),
            });
            // The thread always says what became of the message. Nothing answered and not too
            // long: it was just a chat message, nothing to report.
            if (outcome.tooLong) {
                await this.postAnswerLine(
                    userId,
                    taskId,
                    taskThreadPost('answerTooLong', {
                        limit:
                            typeof outcome.limit === 'number'
                                ? outcome.limit
                                : INBOX_MAX_REPLY_CHARS,
                    }),
                );
                return null;
            }
            if (outcome.routingFailed) {
                await this.postAnswerLine(userId, taskId, taskThreadPost('answerRoutingFailed'));
                return null;
            }
            if (!outcome.answered) return null;
            if (!outcome.delivered) {
                await this.postAnswerLine(userId, taskId, taskThreadPost('answerRecorded'));
                return null;
            }
            const slug = outcome.agentId
                ? [...(lookups.ownedAgentSlugs ?? [])].find(([, id]) => id === outcome.agentId)?.[0]
                : undefined;
            await this.postAnswerLine(
                userId,
                taskId,
                slug ? taskThreadPost('answerSent', { slug }) : taskThreadPost('answerSentUnnamed'),
            );
            return outcome.agentId ?? null;
        } catch (err) {
            this.logger.warn(
                `Task ${taskId}: answering the parked question from chat failed: ${err}`,
            );
            return null;
        }
    }

    /** One keyed system line about a chat answer: the key's reader-locale copy + English `body`. */
    private async postAnswerLine(
        userId: string,
        taskId: string,
        line: TaskThreadPost,
    ): Promise<void> {
        await this.post(userId, {
            taskId,
            authorType: 'system',
            authorId: null,
            body: renderTaskThreadPost(line),
            messageKey: line.key,
            messageParams: line.params ?? null,
        });
    }

    /**
     * Run steering (Wave 4 M5) — the live-run routing rule.
     *
     * Returns `true` when the message was injected into an already-running
     * session for this (task, agent) pair, i.e. the caller must NOT dispatch a
     * second run. Returns `false` for every other outcome — no live run, no
     * steering port bound, the run went terminal mid-flight, or the steer
     * itself failed — so the fan-out falls through to today's dispatch and a
     * steering hiccup can never swallow a user's message.
     *
     * One more `true`: the live run is a REVIEW run (slice AD). Nothing is
     * injected and nothing is dispatched — see the branch below for why.
     */
    private async trySteerLiveRun(
        taskId: string,
        agentId: string,
        userId: string,
        message: SentMessage,
        ownershipScope: OwnershipScope,
    ): Promise<boolean> {
        if (!this.steering || !this.runs) return false;
        try {
            const live = await this.runs.findInFlightForTaskAgent(
                taskId,
                agentId,
                userId,
                ownershipScope,
            );
            if (!live) return false;
            // Reviewer agent stage (slice AD, EW-811) — a live REVIEW run
            // is neither steered nor doubled up on. Steering it would put
            // the poster's words into the reviewer's conversation outside
            // the brief's untrusted-content fence (and `steer` refuses it
            // anyway); falling back to a second, ordinary chat run for the
            // reviewer would make that agent an AUTHOR of this Task, which
            // refuses the review in flight as `self-review` — so any
            // `@reviewer` post, including one the implementer makes through
            // MCP, would cancel the review. Handled here (`true`): the
            // message is already stored in the Task chat, and the review
            // finishes and reports on its own. Mention the agent again once
            // the review run has ended to get a reply.
            if (isAgentReviewRunScope(live.delegationScope)) {
                this.logger.log(
                    `Task ${taskId}: agent ${agentId} is running a review — the chat message is stored, but not injected into the review run and no second run is started.`,
                );
                return true;
            }
            const outcome = await this.steering.steer({
                runId: live.id,
                userId,
                message: message.body,
                attachedFiles: message.attachedFiles,
            });
            if (outcome.dispatched !== 'injected') return false;
            this.logger.log(
                `Task ${taskId}: steered live run ${live.id} for agent ${agentId} instead of dispatching a second run.`,
            );
            return true;
        } catch (err) {
            this.logger.warn(
                `Task ${taskId}: live-run steering for agent ${agentId} failed, falling back to a new run: ${err}`,
            );
            return false;
        }
    }

    /**
     * Record visibility (EW-P1-3, spec §4) — the owner, or anyone `visibleTo(principal)`
     * admits in the active Organization: participants, Team / Work members and, for an
     * `organization` Task, every Organization member. 404 otherwise.
     */
    private async requireReadableTask(
        userId: string,
        taskId: string,
        ownershipScope?: OwnershipScope,
    ): Promise<Task> {
        return (await this.resolveReadableTask(userId, taskId, ownershipScope)).task;
    }

    /** {@link requireReadableTask}, also saying whether the caller owns the Task. */
    private async resolveReadableTask(
        userId: string,
        taskId: string,
        ownershipScope?: OwnershipScope,
    ): Promise<{ task: Task; owned: boolean }> {
        const own = await this.tasks.findByIdAndUser(taskId, userId, ownershipScope);
        if (own) return { task: own, owned: true };
        if (this.accessPolicy && ownershipScope?.organizationId) {
            const context = await this.accessPolicy.contextFor(
                { kind: 'user', userId },
                ownershipScope,
            );
            const visible = await this.tasks.findVisibleById(taskId, context, ownershipScope);
            if (visible) return { task: visible, owned: false };
        }
        throw new NotFoundException(`Task ${taskId} not found.`);
    }

    /**
     * APW-08 T54 — a stored key is a dotted copy path of camelCase segments, ≤ 64 characters
     * (`deliveryPosts.live`). Anything else is dropped (the post keeps its English `body`)
     * rather than refused: a post must not fail because of its translation key.
     */
    private normalizeMessageKey(raw: string | null | undefined): string | null {
        const key = (raw ?? '').trim();
        if (!key) return null;
        if (key.length > MESSAGE_KEY_MAX || !MESSAGE_KEY_RE.test(key)) {
            this.logger.warn(`Dropping an invalid chat message key (${key.slice(0, 80)}).`);
            return null;
        }
        return key;
    }

    private assertBody(
        body: string,
        attachments: readonly TaskChatAttachmentRef[] | null | undefined,
    ): void {
        assertTaskChatBody(body, hasNamedFile(attachments));
    }

    /**
     * Write a Task-chat Activity row in the TASK's workspace (`ownershipScopeOf(task)`),
     * not the request's (C-2): a comment posted by the worker through the remote proxy —
     * the repeat-conflict comment on an upstream-conflict Task — carries no request
     * workspace, so the stamping subscriber would write null/null and the row would be
     * missing from an org-scoped Work's feed. See `TasksService.logActivity`.
     */
    private async logActivity(args: {
        userId: string;
        taskId: string;
        scope: OwnershipScope;
        actionType: ActivityActionType;
        details?: Record<string, unknown>;
        /** The Task's title, kept on the row so it still has a name after a rename or a deletion. */
        title: string;
    }): Promise<void> {
        if (!this.activityLog) return;
        try {
            // Post-rebase fix: develop's CreateActivityLogDto dropped
            // `resourceType`/`resourceId` + renamed SUCCESS → COMPLETED.
            await this.activityLog.log({
                userId: args.userId,
                tenantId: args.scope.tenantId,
                organizationId: args.scope.organizationId,
                action: args.actionType,
                actionType: args.actionType,
                status: ActivityStatus.COMPLETED,
                summary: `Task ${args.taskId} — ${args.actionType}`,
                details: {
                    ...withTaskTitle(args.details, args.title),
                    resourceType: 'task',
                    resourceId: args.taskId,
                },
            });
        } catch (err) {
            this.logger.warn(`Failed to log activity ${args.actionType}: ${err}`);
        }
    }
}
