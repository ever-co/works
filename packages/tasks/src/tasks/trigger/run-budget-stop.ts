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
    type TaskThreadPostLeaf,
    type UnfinishedRunWork,
} from '@ever-works/agent/tasks-domain';

/** A Task run that reached its own spend cap. */
export interface RunBudgetStop {
    runId: string;
    agentId: string;
    userId: string;
    capCents: number;
    task: Task;
    /** Null when the run had no workspace of its own. */
    workspace: ProvisionedTaskWorkspace | null;
}

const THREAD_POSTS: Record<UnfinishedRunWork, TaskThreadPostLeaf> = {
    saved: 'runBudgetReachedSaved',
    'no-changes': 'runBudgetReached',
    'not-saved': 'runBudgetReachedNotSaved',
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

/** Save what the stopped run changed on the Task's branch. Never throws. */
export async function keepWorkOfStoppedRun(
    appContext: INestApplicationContext,
    stop: RunBudgetStop,
    warn: (message: string) => void,
): Promise<UnfinishedRunWork> {
    if (!stop.workspace) return 'no-changes';
    try {
        return await appContext.get(TaskWorkspaceService).keepUnfinishedRun({
            task: stop.task,
            userId: stop.userId,
            agentId: stop.agentId,
            workspace: stop.workspace,
            runId: stop.runId,
        });
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        warn(`Run ${stop.runId}: its unfinished work could not be saved: ${reason}`);
        return 'not-saved';
    }
}

/** Tell the Task's thread that the run stopped at its cap, and what became of its changes. */
export async function postRunBudgetStop(
    appContext: INestApplicationContext,
    stop: RunBudgetStop,
    work: UnfinishedRunWork,
): Promise<void> {
    const post = taskThreadPost(THREAD_POSTS[work], { cap: formatRunBudgetCap(stop.capCents) });
    await appContext.get(TaskChatService).post(stop.userId, {
        taskId: stop.task.id,
        authorType: 'agent',
        authorId: stop.agentId,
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
