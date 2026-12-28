import { Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import {
    SKILL_CAPTURE_BUDGET_MS,
    SKILL_CAPTURE_EMPHASIS_MAX_CHARS,
    SKILL_CAPTURE_RUN_LINES_MAX,
    SKILL_CAPTURE_RUN_STEP,
    SKILL_CAPTURE_TITLE_MAX_CHARS,
    SKILL_REVIEW_STATE_PROPOSED,
    isSkillCaptureOutcome,
    type SkillCaptureOutcome,
    type SkillCaptureStatus,
} from '@ever-works/contracts';
import { AgentRunLogRepository } from '../database/repositories/agent-run-log.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import { SkillRepository } from '../database/repositories/skill.repository';
import type { OwnershipScope } from '../database/ownership-scope';
import type { AgentRun } from '../entities/agent-run.entity';
import type { Skill, SkillOwnerType } from '../entities/skill.entity';
import { AiFacadeService } from '../facades/ai.facade';
import {
    SKILL_CAPTURE_DISPATCHER,
    type SkillCaptureDispatcher,
} from '../tasks/skill-capture-dispatcher';
import type { SkillCapturePayload } from '../tasks/skill-capture.types';
import {
    SKILL_DRAFT_SCHEMA,
    buildSkillDraftPrompt,
    readSkillDraft,
    type SkillDraftAnswer,
} from './skill-capture-draft';
import { isDraftFree, isStrandedDraft, isUnwrittenDraft, newDraftMark } from './skill-capture-mark';
import { buildRunTranscript } from './skill-capture-transcript';
import { skillCaptureRefused } from './skill-refusals';
import { SkillsService, type CreateRunDraftInput } from './skills.service';

export interface StartSkillCaptureInput {
    runId: string;
    /** Where the Skill is attached once it is written. Default: the Agent of the run. */
    ownerType?: SkillOwnerType;
    ownerId?: string;
    title?: string | null;
    emphasis?: string | null;
}

/**
 * Where one drafting stands. `running` while the text is being written, `gone`
 * when there is nothing left to write: the draft was deleted, or already has a
 * text.
 */
export interface SkillCaptureJobResult {
    status: 'running' | 'gone' | SkillCaptureOutcome;
}

/** The run a Skill is written from, and the empty Skill it is written into. */
interface ClaimedDraft {
    skill: Skill;
    mark: string;
    run: AgentRun;
}

/** One internal request may take 45 seconds; the drafting job asks again after this. */
const ANSWER_WITHIN_MS = 20_000;
const GONE: SkillCaptureJobResult = { status: 'gone' };
const RUNNING: SkillCaptureJobResult = { status: 'running' };

const OUTCOME_LINES: Record<SkillCaptureOutcome, string> = {
    drafted: 'A Skill was drafted from this run. No Agent uses it until a person accepts it.',
    nothing_usable:
        "No Skill was made from this run: there wasn't enough work in it to describe step by step.",
    rejected:
        'No Skill was made from this run: the draft held something a Skill must not carry, such as a key.',
    failed: 'No Skill was made from this run: the AI model could not write it. Try again.',
};

/**
 * Skills shelf: turns a finished run into a Skill a person can keep.
 *
 * What a run saw is untrusted text. It is scrubbed of personal data before a
 * model reads it, fenced off as data in the prompt, and the answer is checked
 * and scrubbed again before it is stored. The Skill waits for a review: only
 * `accept`, which a person calls, lets a run read it.
 */
@Injectable()
export class SkillCaptureService {
    private readonly logger = new Logger(SkillCaptureService.name);

    /** The drafts this process is writing, by Skill id. */
    private readonly inFlight = new Map<string, Promise<SkillCaptureJobResult>>();

    constructor(
        private readonly service: SkillsService,
        private readonly skills: SkillRepository,
        private readonly runs: AgentRunRepository,
        private readonly runLogs: AgentRunLogRepository,
        private readonly agents: AgentRepository,
        private readonly ai: AiFacadeService,
        @Optional()
        @Inject(SKILL_CAPTURE_DISPATCHER)
        private readonly dispatcher?: SkillCaptureDispatcher | null,
    ) {}

    /** Ask for a Skill from this run. A second request for the same run answers with the same Skill. */
    async start(
        userId: string,
        input: StartSkillCaptureInput,
        scope?: OwnershipScope,
    ): Promise<SkillCaptureStatus> {
        const run = await this.readRun(userId, input.runId, scope);
        if (run.status !== 'completed') {
            throw skillCaptureRefused(
                'runNotCompleted',
                'Only a run that finished cleanly can be saved as a Skill.',
                run.status,
            );
        }
        const existing = await this.skills.findByCapturedRun(run.id, userId);
        if (existing) {
            return this.resume(userId, run, existing, input);
        }
        const placed = await this.placeDraft(userId, run, input);
        if (placed.isNew) {
            await this.enqueue(payloadOf(userId, run.id, placed.skill.id, input));
        }
        return statusOfSkill(run.id, placed.skill);
    }

    /** Where the Skill of this run stands. */
    async statusOf(
        userId: string,
        runId: string,
        scope?: OwnershipScope,
    ): Promise<SkillCaptureStatus> {
        const run = await this.readRun(userId, runId, scope);
        const skill = await this.skills.findByCapturedRun(run.id, userId);
        if (!skill) {
            return noSkill(run.id, await this.lastOutcomeOf(run.id));
        }
        if (isStrandedDraft(skill)) {
            return noSkill(run.id, 'failed');
        }
        return statusOfSkill(run.id, skill);
    }

    /** A person read the draft and wants it used. */
    async accept(userId: string, skillId: string, scope?: OwnershipScope): Promise<Skill> {
        const skill = await this.service.getOne(userId, skillId, scope);
        if (skill.reviewState !== SKILL_REVIEW_STATE_PROPOSED) {
            throw skillCaptureRefused('notProposed', 'This Skill does not wait for a review.');
        }
        if (isUnwrittenDraft(skill)) {
            throw skillCaptureRefused('stillDrafting', 'This Skill is still being written.');
        }
        return this.service.acceptRunDraft(userId, skill);
    }

    /**
     * Write the draft, or join the process that writes it. Answers `running`
     * when the text is not there yet; the drafting job then asks again.
     */
    async draftFromRun(payload: SkillCapturePayload): Promise<SkillCaptureJobResult> {
        let drafting = this.inFlight.get(payload.skillId);
        if (!drafting) {
            drafting = this.draftOnce(payload).finally(() => this.inFlight.delete(payload.skillId));
            this.inFlight.set(payload.skillId, drafting);
        }
        return settleWithin(drafting, ANSWER_WITHIN_MS, RUNNING);
    }

    private async readRun(
        userId: string,
        runId: string,
        scope?: OwnershipScope,
    ): Promise<AgentRun> {
        const run = await this.runs.findByIdAndUser(runId, userId, scope);
        const agent = run && (await this.agents.findByIdAndUser(run.agentId, userId, scope));
        if (!run || !agent) {
            throw new NotFoundException('AgentRun not found.');
        }
        return run;
    }

    /** The run has a Skill already. One that nobody writes any more is started again. */
    private async resume(
        userId: string,
        run: AgentRun,
        skill: Skill,
        input: StartSkillCaptureInput,
    ): Promise<SkillCaptureStatus> {
        if (!isStrandedDraft(skill)) {
            return statusOfSkill(run.id, skill);
        }
        const restarted = await this.service.restartRunDraft(
            userId,
            skill,
            draftRequestOf(userId, run, input),
        );
        if (!restarted) {
            return this.statusOf(userId, run.id);
        }
        await this.enqueue(payloadOf(userId, run.id, skill.id, input));
        return statusOfSkill(run.id, restarted);
    }

    /**
     * The empty Skill of this run. The unique index on the run decides between
     * two requests at once; the one that comes second takes the row of the first.
     */
    private async placeDraft(
        userId: string,
        run: AgentRun,
        input: StartSkillCaptureInput,
    ): Promise<{ skill: Skill; isNew: boolean }> {
        try {
            const skill = await this.service.createRunDraft(
                userId,
                draftRequestOf(userId, run, input),
            );
            return { skill, isNew: true };
        } catch (error) {
            const first = await this.skills.findByCapturedRun(run.id, userId);
            if (!first) throw error;
            return { skill: first, isNew: false };
        }
    }

    /** Hand the drafting to the job runtime, or do it in this process when there is none. */
    private async enqueue(payload: SkillCapturePayload): Promise<void> {
        const jobId = await this.dispatch(payload);
        if (jobId !== null) return;
        void this.draftFromRun(payload).catch((error) => {
            this.logger.warn(`Drafting Skill ${payload.skillId} failed: ${messageOf(error)}`);
        });
    }

    private async dispatch(payload: SkillCapturePayload): Promise<string | null> {
        if (!this.dispatcher) return null;
        try {
            return await this.dispatcher.dispatchSkillCapture(payload);
        } catch (error) {
            this.logger.warn(
                `Skill ${payload.skillId} is drafted in this process, the job runtime refused it: ${messageOf(error)}`,
            );
            return null;
        }
    }

    private async draftOnce(payload: SkillCapturePayload): Promise<SkillCaptureJobResult> {
        const skill = await this.skills.findByIdAndUser(payload.skillId, payload.userId);
        const belongsToRun = skill?.capturedFromRunId === payload.runId;
        if (!skill || !belongsToRun || !isUnwrittenDraft(skill)) return GONE;
        if (!isDraftFree(skill)) return RUNNING;

        const mark = newDraftMark('writing');
        const claimed = await this.skills.updateUnwrittenDraft(
            skill.id,
            payload.userId,
            skill.contentHash,
            { contentHash: mark },
        );
        if (!claimed) return RUNNING;

        const run = await this.runs.findByIdAndUser(payload.runId, payload.userId);
        if (!run) return this.giveUp({ skill, mark }, payload, 'failed');
        try {
            return await this.write({ skill, mark, run }, payload);
        } catch (error) {
            this.logger.warn(
                `Drafting Skill ${skill.id} from run ${run.id} failed: ${messageOf(error)}`,
            );
            return this.giveUp({ skill, mark }, payload, 'failed');
        }
    }

    private async write(
        claimed: ClaimedDraft,
        payload: SkillCapturePayload,
    ): Promise<SkillCaptureJobResult> {
        const logs = await this.runLogs.findByRun(claimed.run.id, SKILL_CAPTURE_RUN_LINES_MAX);
        const transcript = buildRunTranscript(logs, claimed.run.summary);
        if (!transcript.hasWork) {
            return this.giveUp(claimed, payload, 'nothing_usable');
        }
        const emphasis = emphasisOf(payload);
        const answer = await this.askModel(
            buildSkillDraftPrompt(transcript.text, emphasis),
            payload.userId,
            claimed.run.agentId,
        );
        const verdict = readSkillDraft(answer, await this.titleToKeep(claimed.skill, payload));
        if (verdict.status !== 'usable') {
            return this.giveUp(claimed, payload, verdict.status);
        }
        const skill = await this.service.fillRunDraft(
            payload.userId,
            claimed.skill.id,
            claimed.mark,
            verdict.draft,
        );
        if (!skill) return GONE;
        await this.attach(skill);
        await this.note(payload.runId, 'drafted');
        return { status: 'drafted' };
    }

    private async askModel(
        prompt: string,
        userId: string,
        agentId: string,
    ): Promise<SkillDraftAnswer> {
        const asked = this.ai.askJson(
            prompt,
            SKILL_DRAFT_SCHEMA,
            { temperature: 0.2 },
            { userId, agentId },
        );
        const response = await settleWithin(asked, SKILL_CAPTURE_BUDGET_MS, null);
        if (!response) {
            throw new Error('the AI model did not answer in time');
        }
        return response.result;
    }

    /** A title the person typed, in the form or on the Skill's page in the meantime. */
    private async titleToKeep(
        claimed: Skill,
        payload: SkillCapturePayload,
    ): Promise<string | null> {
        const current = await this.skills.findByIdAndUser(claimed.id, payload.userId);
        const title = current?.title ?? claimed.title;
        const wasRenamed = title !== claimed.title;
        if (payload.keepTitle || wasRenamed) return title;
        return null;
    }

    /**
     * Attach the draft where the person asked for it. A binding of a Skill that
     * waits for a review has no effect yet, and the Skill's page shows it.
     */
    private async attach(skill: Skill): Promise<void> {
        const targetId = skill.ownerType === 'tenant' ? null : skill.ownerId;
        try {
            await this.service.createBinding(skill.userId, {
                skillId: skill.id,
                targetType: skill.ownerType,
                targetId,
                workspace: {
                    tenantId: skill.tenantId ?? null,
                    organizationId: skill.organizationId ?? null,
                },
            });
        } catch (error) {
            this.logger.warn(`Skill ${skill.id} could not be attached: ${messageOf(error)}`);
        }
    }

    /** Nothing came out of the run: take the empty Skill away and say why in the run's log. */
    private async giveUp(
        claimed: Pick<ClaimedDraft, 'skill' | 'mark'>,
        payload: SkillCapturePayload,
        outcome: SkillCaptureOutcome,
    ): Promise<SkillCaptureJobResult> {
        const removed = await this.skills.deleteUnwrittenDraft(
            claimed.skill.id,
            payload.userId,
            claimed.mark,
        );
        if (!removed) return GONE;
        await this.note(payload.runId, outcome);
        return { status: outcome };
    }

    private async note(runId: string, outcome: SkillCaptureOutcome): Promise<void> {
        try {
            await this.runLogs.append({
                runId,
                level: 'INFO',
                step: SKILL_CAPTURE_RUN_STEP,
                message: OUTCOME_LINES[outcome],
                metadata: { outcome },
            });
        } catch (error) {
            this.logger.warn(`Run ${runId}: its Skill outcome was not logged: ${messageOf(error)}`);
        }
    }

    private async lastOutcomeOf(runId: string): Promise<SkillCaptureOutcome | null> {
        const line = await this.runLogs.findLatestByStep(runId, SKILL_CAPTURE_RUN_STEP);
        const outcome = line?.metadata?.outcome;
        return isSkillCaptureOutcome(outcome) ? outcome : null;
    }
}

function statusOfSkill(runId: string, skill: Skill): SkillCaptureStatus {
    return {
        runId,
        state: captureStateOf(skill),
        skillId: skill.id,
        title: skill.title,
        lastOutcome: null,
    };
}

function captureStateOf(skill: Skill): SkillCaptureStatus['state'] {
    if (isUnwrittenDraft(skill)) return 'drafting';
    if (skill.reviewState === SKILL_REVIEW_STATE_PROPOSED) return 'needs_review';
    return 'accepted';
}

function noSkill(runId: string, lastOutcome: SkillCaptureOutcome | null): SkillCaptureStatus {
    return { runId, state: 'none', skillId: null, title: null, lastOutcome };
}

function payloadOf(
    userId: string,
    runId: string,
    skillId: string,
    input: StartSkillCaptureInput,
): SkillCapturePayload {
    const payload = { skillId, runId, userId, keepTitle: titleOf(input) !== null };
    const emphasis = input.emphasis?.trim();
    if (!emphasis) return payload;
    return { ...payload, emphasis: emphasis.slice(0, SKILL_CAPTURE_EMPHASIS_MAX_CHARS) };
}

function draftRequestOf(
    userId: string,
    run: AgentRun,
    input: StartSkillCaptureInput,
): CreateRunDraftInput {
    const typedTitle = titleOf(input);
    return {
        ownerType: input.ownerType ?? 'agent',
        ownerId: ownerIdOf(userId, run, input),
        runId: run.id,
        title: typedTitle ?? 'Skill from a run',
        titleIsTyped: typedTitle !== null,
    };
}

function titleOf(input: StartSkillCaptureInput): string | null {
    const title = input.title?.trim();
    if (!title) return null;
    return title.slice(0, SKILL_CAPTURE_TITLE_MAX_CHARS);
}

/** Every Agent of the person is one owner: the person. Any other owner is named by the request. */
function ownerIdOf(userId: string, run: AgentRun, input: StartSkillCaptureInput): string {
    if (input.ownerType === 'tenant') return userId;
    return input.ownerId ?? run.agentId;
}

function emphasisOf(payload: SkillCapturePayload): string | null {
    const emphasis = payload.emphasis?.trim();
    if (!emphasis) return null;
    return emphasis.slice(0, SKILL_CAPTURE_EMPHASIS_MAX_CHARS);
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The value of `work`, or `late` when it takes longer. A late failure is swallowed, nobody waits for it. */
async function settleWithin<T, L>(work: Promise<T>, ms: number, late: L): Promise<T | L> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<L>((resolve) => {
        timer = setTimeout(() => resolve(late), ms);
    });
    work.catch(() => undefined);
    try {
        return await Promise.race([work, deadline]);
    } finally {
        clearTimeout(timer);
    }
}
