import type { INestApplicationContext } from '@nestjs/common';
import {
    AgentEscalationService,
    formatRunBudgetCap,
    runBudgetStopSentence,
} from '@ever-works/agent/agents';
import type { Task } from '@ever-works/agent/entities';
import {
    renderTaskThreadPost,
    TaskChatService,
    taskThreadPost,
    TaskWorkspaceService,
    type ProvisionedTaskWorkspace,
    type TaskThreadPost,
    type TaskThreadPostLeaf,
    type UnfinishedRunWork,
} from '@ever-works/agent/tasks-domain';

/** A Task run that ended before its work was done. */
export interface UnfinishedRun {
    runId: string;
    agentId: string;
    userId: string;
    task: Task;
    /** Null when the run had no workspace of its own. */
    workspace: ProvisionedTaskWorkspace | null;
    /** The time limit the run had. */
    limitSeconds: number;
}

/** A Task run that reached its own spend cap. */
export interface RunBudgetStop extends UnfinishedRun {
    capCents: number;
}

/** Why a run ended early, as its Task's thread says it. */
export type EarlyRunEnd = 'interrupted' | 'failed' | 'time-limit';

/** A push that never answers must not keep the run from being recorded as ended. */
const SAVE_LIMIT_MS = 5 * 60_000;

const THREAD_POSTS: Record<UnfinishedRunWork, TaskThreadPostLeaf> = {
    saved: 'runBudgetReachedSaved',
    'no-changes': 'runBudgetReached',
    'not-saved': 'runBudgetReachedNotSaved',
};

const EARLY_END_POSTS: Record<Exclude<EarlyRunEnd, 'time-limit'>, TaskThreadPostLeaf> = {
    interrupted: 'runInterruptedSaved',
    failed: 'runFailedSaved',
};

const TIME_LIMIT_POSTS: Record<UnfinishedRunWork, TaskThreadPostLeaf> = {
    saved: 'runTimeLimitSaved',
    'no-changes': 'runTimeLimitNoChanges',
    'not-saved': 'runTimeLimitNotSaved',
};

const WORK_NOTES: Record<UnfinishedRunWork, string | null> = {
    saved: "The changes so far are saved on this Task's branch.",
    'no-changes': null,
    'not-saved': "The changes of this run could not be saved on this Task's branch.",
};

/** What happened to the changes of the stopped run, in words; null when it left none. */
export function describeUnfinishedWork(work: UnfinishedRunWork): string | null {
    return WORK_NOTES[work];
}

/** The answer of `work`, or an error once `limitMs` have passed. */
export async function withinLimit<T>(work: Promise<T>, limitMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`no answer after ${limitMs / 1000} seconds`));
        }, limitMs);
    });
    try {
        return await Promise.race([work, limit]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Save what a run changed on the Task's branch, where the next run of the Task
 * goes on from it. Opens no pull request and does not move the Task. Never throws.
 */
export async function keepWorkOfRun(
    appContext: INestApplicationContext,
    run: UnfinishedRun,
    warn: (message: string) => void,
): Promise<UnfinishedRunWork> {
    if (!run.workspace) return 'no-changes';
    try {
        const saving = appContext.get(TaskWorkspaceService).keepUnfinishedRun({
            task: run.task,
            userId: run.userId,
            agentId: run.agentId,
            workspace: run.workspace,
            runId: run.runId,
        });
        return await withinLimit(saving, SAVE_LIMIT_MS);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        warn(`Run ${run.runId}: its unfinished work could not be saved: ${reason}`);
        return 'not-saved';
    }
}

/** Tell the Task's thread what became of the changes of a run that ended early. */
export async function postEarlyRunEnd(
    appContext: INestApplicationContext,
    run: UnfinishedRun,
    end: EarlyRunEnd,
    work: UnfinishedRunWork,
): Promise<void> {
    if (end === 'time-limit') {
        await postAsAgent(appContext, run, timeLimitPost(run, work));
        return;
    }
    if (work === 'no-changes') return;
    const savedPost = taskThreadPost(EARLY_END_POSTS[end], { branch: run.workspace?.branch });
    const post = work === 'saved' ? savedPost : taskThreadPost('runEndedNotSaved');
    await postAsAgent(appContext, run, post);
}

/** Said for a run without changes as well: nothing else in the thread tells why it ended. */
function timeLimitPost(run: UnfinishedRun, work: UnfinishedRunWork): TaskThreadPost {
    const minutes = Math.round(run.limitSeconds / 6) / 10;
    if (!run.workspace) return taskThreadPost('runTimeLimit', { minutes });
    const branch = work === 'saved' ? run.workspace.branch : null;
    return taskThreadPost(TIME_LIMIT_POSTS[work], { minutes, branch });
}

/** Tell the Task's thread that the run stopped at its cap, and what became of its changes. */
export async function postRunBudgetStop(
    appContext: INestApplicationContext,
    stop: RunBudgetStop,
    work: UnfinishedRunWork,
): Promise<void> {
    const post = taskThreadPost(THREAD_POSTS[work], { cap: formatRunBudgetCap(stop.capCents) });
    await postAsAgent(appContext, stop, post);
}

async function postAsAgent(
    appContext: INestApplicationContext,
    run: UnfinishedRun,
    post: TaskThreadPost,
): Promise<void> {
    await appContext.get(TaskChatService).post(run.userId, {
        taskId: run.task.id,
        authorType: 'agent',
        authorId: run.agentId,
        body: renderTaskThreadPost(post),
        messageKey: post.key,
        messageParams: post.params ?? null,
    });
}

/** Put the stopped run into "Needs you". */
export async function escalateRunBudgetStop(
    appContext: INestApplicationContext,
    stop: RunBudgetStop,
): Promise<void> {
    await appContext.get(AgentEscalationService).record({
        userId: stop.userId,
        reasonCode: 'budget-stop',
        runId: stop.runId,
        taskId: stop.task.id,
        workId: stop.task.workId ?? null,
        agentId: stop.agentId,
        tenantId: stop.task.tenantId ?? null,
        organizationId: stop.task.organizationId ?? null,
        summary: runBudgetStopSentence(stop.capCents),
        decisionNeeded: describeRunBudgetDecision(stop),
    });
}

/** What a person can do about a run stopped at its cap. */
export function describeRunBudgetDecision(stop: Pick<RunBudgetStop, 'capCents' | 'task'>): string {
    const cap = formatRunBudgetCap(stop.capCents);
    const resume = `Reply to resume the run with up to ${cap} more, or finish the Task by hand.`;
    if (!stop.task.missionId) return resume;
    return `${resume} The cap for new runs is set on the Mission page, under Guardrails override.`;
}
