import { Injectable, Logger } from '@nestjs/common';
import { AgentRepository } from '../database/repositories/agent.repository';
import { AgentExportService } from '../agents/agent-export.service';
import { Optional } from '@nestjs/common';
import { SKILL_REVIEW_STATE_PROPOSED } from '@ever-works/contracts';
import { SkillRepository } from '../database/repositories/skill.repository';
import { SkillBindingRepository } from '../database/repositories/skill-binding.repository';
import { SkillFileRepository } from '../database/repositories/skill-file.repository';
import { isUnwrittenDraft } from '../skills/skill-capture-mark';
import { TaskRepository } from '../database/repositories/task.repository';
import { UserRepository } from '../database/repositories/user.repository';
import type { TaskChatMessage } from '../entities/task-chat-message.entity';
import {
    TaskAssigneeRepository,
    TaskReviewerRepository,
    TaskApproverRepository,
    TaskChatMessageRepository,
} from '../database/repositories/task-side.repositories';
import { ChatAuthorNames, chatAuthorNamesFrom } from '../tasks-domain/task-chat-author-names';
import { textOrFileNames } from '../tasks-domain/task-chat-files';
import { ExportUnreadParts } from './export-unread-parts';
import {
    type AccountExportV2Tail,
    type AgentsSkillsTasksExportOptions,
    type ExportedAgent,
    type ExportedSkill,
    type ExportedSkillBinding,
    type ExportedTask,
    type ExportedTaskChatMessage,
} from './agents-skills-tasks-types';

/**
 * Tasks/Agents/Skills feature — Phase 19 (ADR-008 v1).
 *
 * Standalone extension service that gathers the v2 account-transfer
 * payload tail (Agents + Skills + Tasks). The existing
 * `AccountExportService` composes it via the new opts toggle.
 *
 * Designed for additive integration: callers pass the option flags
 * + (optionally) a slug→local-id resolver map; the service returns
 * a JSON-serializable tail object. Empty arrays are stable defaults
 * so the wrapper can decide whether to bump payload version.
 */
@Injectable()
export class AgentsSkillsTasksExportService {
    private readonly logger = new Logger(AgentsSkillsTasksExportService.name);

    constructor(
        private readonly agents: AgentRepository,
        private readonly agentExport: AgentExportService,
        private readonly skills: SkillRepository,
        private readonly bindings: SkillBindingRepository,
        private readonly tasks: TaskRepository,
        private readonly assignees: TaskAssigneeRepository,
        private readonly reviewers: TaskReviewerRepository,
        private readonly approvers: TaskApproverRepository,
        private readonly chat: TaskChatMessageRepository,
        // Skill files feature — companion-file metadata rides along with
        // each exported skill. Trailing + @Optional() so existing
        // positional constructor calls (unit tests) keep working; unbound
        // → skills export exactly as before, without `files`.
        @Optional() private readonly skillFiles?: SkillFileRepository,
        // Names the authors of exported chat messages. Trailing + @Optional() for the same
        // reason; unbound, the messages of people go without a name.
        @Optional() private readonly users?: UserRepository,
    ) {}

    /**
     * `unread` collects the parts a failed read left empty, for the file to name them; a
     * caller without one gets the same tail as before.
     */
    async exportTail(
        userId: string,
        options: AgentsSkillsTasksExportOptions = {},
        unread: ExportUnreadParts = new ExportUnreadParts(),
    ): Promise<AccountExportV2Tail> {
        const out: AccountExportV2Tail = {};

        if (options.includeAgents) {
            out.agents = await this.exportAgents(userId, unread);
        }
        if (options.includeSkills) {
            out.skills = await this.exportSkills(userId, unread);
        }
        if (options.includeTasks) {
            out.tasks = await this.exportTasks(userId, options.includeTaskChat === true, unread);
        }

        return out;
    }

    private async exportAgents(
        userId: string,
        unread: ExportUnreadParts,
    ): Promise<ExportedAgent[]> {
        const { rows } = await this.agents.findByUserIdScoped(userId, { limit: 1000 }).catch(() => {
            unread.noneExported('Agents');
            return { rows: [], total: 0 };
        });
        const exported: ExportedAgent[] = [];
        for (const agent of rows) {
            try {
                const env = await this.agentExport.exportOne(userId, agent.id);
                exported.push({ ...(env as any), __kind: 'agent' });
            } catch (err) {
                this.logger.warn(`Skipping Agent ${agent.id} in export: ${err}`);
                unread.notExported(`Agent ${agent.name}`);
            }
        }
        return exported;
    }

    private async exportSkills(
        userId: string,
        unread: ExportUnreadParts,
    ): Promise<ExportedSkill[]> {
        const { rows } = await this.skills
            .findByUserIdFiltered(userId, { limit: 1000 })
            .catch(() => {
                unread.noneExported('Skills');
                return { rows: [], total: 0 };
            });
        const out: ExportedSkill[] = [];
        for (const skill of rows) {
            // Still being written from a run: there is no text to export yet.
            if (isUnwrittenDraft(skill)) continue;
            const owner = `Skill ${skill.slug}`;
            const skillBindings = await unread.readOr(
                this.bindings.findBySkillId(skill.id),
                [],
                owner,
                'its bindings',
                { section: 'skills', slug: skill.slug, field: 'bindings' },
            );
            const bindings: ExportedSkillBinding[] = skillBindings.map((b) => ({
                targetType: b.targetType,
                // Cross-tenant ids are meaningless — the importer re-resolves
                // the target via local slug lookup. Tenant bindings carry
                // null because the userId alone identifies them.
                targetSlug: b.targetType === 'tenant' ? null : (b.targetId ?? null),
                priority: b.priority,
                injectIntoAgent: b.injectIntoAgent,
                injectIntoGenerator: b.injectIntoGenerator,
            }));
            // Skill files feature — companion-file metadata (bytes stay in
            // the uploads spine; uploadId is the content sha256). One of
            // the THREE whitelist places for new skill fields — the others
            // are `ExportedSkill` (types) and the import service.
            const files = this.skillFiles
                ? (
                      await unread.readOr(
                          this.skillFiles.findBySkillId(skill.id, userId),
                          [],
                          owner,
                          'its files',
                          { section: 'skills', slug: skill.slug, field: 'files' },
                      )
                  ).map((f) => ({
                      uploadId: f.uploadId,
                      filename: f.filename,
                      kind: f.kind,
                      sizeBytes: f.sizeBytes,
                      mime: f.mime,
                  }))
                : [];
            const exported: ExportedSkill = {
                __kind: 'skill',
                ownerType: skill.ownerType,
                // Review-fix I9: this is the source ownerId (UUID),
                // not a slug. Field renamed to ownerSourceId.
                ownerSourceId: skill.ownerType === 'tenant' ? null : skill.ownerId,
                slug: skill.slug,
                title: skill.title,
                description: skill.description,
                frontmatter: skill.frontmatter as Record<string, unknown>,
                instructionsMd: skill.instructionsMd,
                sourceCatalogSlug: skill.sourceCatalogSlug ?? null,
                sourceCatalogVersion: skill.sourceCatalogVersion ?? null,
                version: skill.version,
                bindings,
                invocationSlug: skill.invocationSlug ?? null,
                files,
            };
            if (skill.reviewState === SKILL_REVIEW_STATE_PROPOSED) exported.awaitsReview = true;
            out.push(exported);
        }
        return out;
    }

    private async exportTasks(
        userId: string,
        includeChat: boolean,
        unread: ExportUnreadParts,
    ): Promise<ExportedTask[]> {
        const { rows } = await this.tasks
            .findByUserIdFiltered(userId, { limit: 1000 })
            .catch(() => {
                unread.noneExported('Tasks');
                return { rows: [], total: 0 };
            });

        // Build an id→slug lookup so parent + parent-recurring pointers can be
        // rewritten in slug-space (cross-tenant ids are meaningless).
        const idToSlug = new Map<string, string>();
        for (const t of rows) idToSlug.set(t.id, t.slug);

        const authorNames = chatAuthorNamesFrom(this.users, this.agents);
        const out: ExportedTask[] = [];
        for (const task of rows) {
            const owner = `Task ${task.slug}`;
            const [a, r, ap] = await Promise.all([
                unread.readOr(this.assignees.findByTaskId(task.id), [], owner, 'its assignees', {
                    section: 'tasks',
                    slug: task.slug,
                    field: 'assignees',
                }),
                unread.readOr(this.reviewers.findByTaskId(task.id), [], owner, 'its reviewers', {
                    section: 'tasks',
                    slug: task.slug,
                    field: 'reviewers',
                }),
                unread.readOr(this.approvers.findByTaskId(task.id), [], owner, 'its approvers', {
                    section: 'tasks',
                    slug: task.slug,
                    field: 'approvers',
                }),
            ]);
            const chat = await this.exportChat(task, includeChat, owner, unread);

            out.push({
                __kind: 'task',
                slug: task.slug,
                title: task.title,
                description: task.description ?? null,
                status: task.status,
                priority: task.priority,
                labels: task.labels ?? null,
                // Review-fix I9: these are source UUIDs, not slugs.
                // Field names corrected to match the actual values.
                missionSourceId: task.missionId ?? null,
                ideaSourceId: task.ideaId ?? null,
                workSourceId: task.workId ?? null,
                parentTaskSlug: task.parentTaskId
                    ? (idToSlug.get(task.parentTaskId) ?? null)
                    : null,
                isRecurring: task.isRecurring,
                recurrenceRule: task.recurrenceRule ?? null,
                recurrenceTimezone: task.recurrenceTimezone ?? null,
                recurrenceEndsAt: task.recurrenceEndsAt?.toISOString() ?? null,
                recurrenceMaxOccurrences: task.recurrenceMaxOccurrences ?? null,
                recurrenceMaxOpenInstances: task.recurrenceMaxOpenInstances ?? null,
                parentRecurringTaskSlug: task.parentRecurringTaskId
                    ? (idToSlug.get(task.parentRecurringTaskId) ?? null)
                    : null,
                assignees: a.map((row) => ({ type: row.assigneeType, identifier: row.assigneeId })),
                reviewers: r.map((row) => ({ type: row.reviewerType, identifier: row.reviewerId })),
                approvers: ap.map((row) => ({
                    type: row.approverType,
                    identifier: row.approverId,
                })),
                requireAllApprovers: task.requireAllApprovers,
                // User-authored Task settings — isolation override + quality
                // gates. Without these an export/import silently resets a
                // Task that opted into isolation or curated its own checks.
                // (Branch/PR/run state is deliberately excluded — see the
                // note on `ExportedTask`.)
                isolationMode: task.isolationMode ?? null,
                acceptanceChecks: Array.isArray(task.acceptanceChecks)
                    ? task.acceptanceChecks
                    : null,
                maxGateAttempts:
                    typeof task.maxGateAttempts === 'number' ? task.maxGateAttempts : null,
                // "Also work in" repositories. Emitted as stored — the
                // import side is what decides whether an entry may be
                // restored into the receiving account (see `ExportedTask`).
                extraRepos: Array.isArray(task.extraRepos) ? task.extraRepos : null,
                createdAt: task.createdAt.toISOString(),
                startedAt: task.startedAt?.toISOString() ?? null,
                completedAt: task.completedAt?.toISOString() ?? null,
                chat: await exportedMessages(chat, authorNames),
                ...leftOutField(chat),
            });
        }
        return out;
    }

    /**
     * A Task's chat as the export writes it: its newest messages, oldest of them first, and how
     * many older ones were left out. `undefined` when the caller did not ask for chat.
     */
    private async exportChat(
        task: { id: string; slug: string },
        includeChat: boolean,
        owner: string,
        unread: ExportUnreadParts,
    ): Promise<ExportedChat | undefined> {
        if (!includeChat) {
            return undefined;
        }
        const messages = await unread.readOr(
            this.chat.findNewestByTaskId(task.id, CHAT_MESSAGES_PER_TASK),
            [],
            owner,
            'its chat messages',
            { section: 'tasks', slug: task.slug, field: 'chat' },
        );
        if (messages.length < CHAT_MESSAGES_PER_TASK) {
            return { messages, leftOut: 0 };
        }
        const total = await unread.readOr(
            this.chat.countByTaskId(task.id),
            messages.length,
            owner,
            'the number of older chat messages it left out',
            { section: 'tasks', slug: task.slug, field: 'chatMessagesLeftOut' },
        );
        return { messages, leftOut: Math.max(0, total - messages.length) };
    }
}

/**
 * A Task's chat messages as the file holds them, each with its author's name when the app
 * has one to show: the exporting person reads all of them on the Task page already.
 */
async function exportedMessages(
    chat: ExportedChat | undefined,
    authorNames: ChatAuthorNames,
): Promise<ExportedTaskChatMessage[] | undefined> {
    if (!chat) {
        return undefined;
    }
    const messages: ExportedTaskChatMessage[] = [];
    for (const m of chat.messages) {
        const message: ExportedTaskChatMessage = {
            authorType: m.authorType,
            authorIdentifier: m.authorId,
            // An import refuses a message without a text.
            body: textOrFileNames(m),
            createdAt: m.createdAt.toISOString(),
        };
        const authorName = await authorNames.nameOf(m.authorType, m.authorId);
        if (authorName) {
            message.authorName = authorName;
        }
        messages.push(message);
    }
    return messages;
}

/** How many chat messages of one Task an export writes: the newest ones. */
const CHAT_MESSAGES_PER_TASK = 500;

interface ExportedChat {
    messages: TaskChatMessage[];
    leftOut: number;
}

/** The count of older chat messages the export left out, only when there are some. */
function leftOutField(chat: ExportedChat | undefined): { chatMessagesLeftOut?: number } {
    if (!chat || chat.leftOut === 0) {
        return {};
    }
    return { chatMessagesLeftOut: chat.leftOut };
}
