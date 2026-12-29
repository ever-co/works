import { runAgentNowAction } from '@/app/actions/agents';
import {
    pauseAgentFromPaletteAction,
    pauseMissionFromPaletteAction,
    resumeAgentFromPaletteAction,
    resumeMissionFromPaletteAction,
    type PaletteChangeAnswer,
} from '@/app/actions/dashboard/palette-commands';
import { runWorkSchedule } from '@/app/actions/dashboard/work-schedule';
import { runTaskAction, type RunTaskActionResult } from '@/app/actions/tasks';
import { runNowSkipMessageKey } from '@/components/agents/agent-run-now';
import { isRunRefused, runRefusalKey, runRefusalText } from '@/components/tasks/run-refusal';
import { RUN_AGENT_AMBIGUOUS, RUN_ALREADY_IN_FLIGHT, RUN_NO_AGENT } from '@/lib/api/tasks.shared';
import { queuedReasonKey } from '@/lib/runs/queued-reason';
import type { PaletteStatefulCommandId, PaletteTranslator } from './types';

/**
 * How a command ended. A refusal carries what the person should read, when anything is known.
 * `unknown`: no answer arrived, so the change may be there or not, and the message says so.
 */
export type PaletteCommandOutcome =
    | { kind: 'done'; notice?: string }
    | { kind: 'refused'; reason: string | null }
    | { kind: 'unknown'; message: string };

const DONE: PaletteCommandOutcome = { kind: 'done' };

function refused(reason: string | null | undefined): PaletteCommandOutcome {
    return { kind: 'refused', reason: reason || null };
}

function outcomeOfChange(answer: PaletteChangeAnswer): PaletteCommandOutcome {
    if (answer.ok) return DONE;
    return refused(answer.message);
}

async function runAgent(t: PaletteTranslator, id: string): Promise<PaletteCommandOutcome> {
    const answer = await runAgentNowAction(id);
    if (!answer.ok) return refused(answer.message);
    if (answer.outcome === 'dispatched') return DONE;
    const skipKey = runNowSkipMessageKey(answer.reason);
    return refused(t(`dashboard.agentsPage.settings.identity.${skipKey}`));
}

async function runSchedule(id: string): Promise<PaletteCommandOutcome> {
    const answer = await runWorkSchedule(id);
    if (answer.success) return DONE;
    return refused(answer.error);
}

const RUN_MENU = 'dashboard.tasksPage.runMenu';

/** The refusals of a Task run that already have a sentence in every language. */
const TASK_REFUSAL_KEYS: ReadonlyMap<string, string> = new Map([
    [RUN_NO_AGENT, 'noAgentAssigned'],
    [RUN_AGENT_AMBIGUOUS, 'pickAgent'],
    [RUN_ALREADY_IN_FLIGHT, 'alreadyInFlight'],
]);

function taskRefusal(
    t: PaletteTranslator,
    answer: Extract<RunTaskActionResult, { ok: false }>,
): PaletteCommandOutcome {
    const key = TASK_REFUSAL_KEYS.get(answer.code);
    if (key) return refused(t(`${RUN_MENU}.${key}`));
    return refused(answer.message);
}

async function runTask(t: PaletteTranslator, id: string): Promise<PaletteCommandOutcome> {
    const answer = await runTaskAction(id);
    if (!answer.ok) return taskRefusal(t, answer);
    const { run } = answer;
    if (isRunRefused(run)) {
        const key = runRefusalKey(run.error);
        if (key) return refused(t(`${RUN_MENU}.refusals.${key}`));
        return refused(runRefusalText(run.error, t(`${RUN_MENU}.refusedFallback`)));
    }
    if (run.parked) {
        const reason = queuedReasonKey(run.queuedReason);
        return { kind: 'done', notice: t(`dashboard.queuedReason.${reason}`) };
    }
    return DONE;
}

type Perform = (t: PaletteTranslator, id: string) => Promise<PaletteCommandOutcome>;

/** What each command calls. Every one is a route of the API that a page already uses. */
export const PERFORM_COMMAND: Record<PaletteStatefulCommandId, Perform> = {
    pauseAgent: async (_t, id) => outcomeOfChange(await pauseAgentFromPaletteAction(id)),
    resumeAgent: async (_t, id) => outcomeOfChange(await resumeAgentFromPaletteAction(id)),
    runAgent,
    pauseMission: async (_t, id) => outcomeOfChange(await pauseMissionFromPaletteAction(id)),
    resumeMission: async (_t, id) => outcomeOfChange(await resumeMissionFromPaletteAction(id)),
    runWorkSchedule: (_t, id) => runSchedule(id),
    runTask,
};
