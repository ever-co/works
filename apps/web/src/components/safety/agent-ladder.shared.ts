import {
    compareRung,
    type LadderedActionCategory,
    type ResolvedLadder,
    type ResolvedLadderEntry,
    type TrustRung,
} from '@ever-works/contracts';
import { isNeverAvailable, rungCellState, type RungCellState } from './ladder.shared';

/** The states of one agent's ladder, in the order of its legend. */
export const AGENT_CELL_STATES: readonly RungCellState[] = [
    'current',
    'starting',
    'available',
    'narrowOnly',
    'notOffered',
    'aboveLimit',
];

/** What choosing one rung for one agent leads to. An agent's own ladder only ever goes down. */
export type AgentRungChoice =
    | { kind: 'none' }
    | { kind: 'narrow'; rung: TrustRung }
    | { kind: 'narrowOnly' }
    | { kind: 'ceiling' }
    | { kind: 'money' };

export function agentCellState(entry: ResolvedLadderEntry, rung: TrustRung): RungCellState {
    const state = rungCellState(entry, rung);
    if (state !== 'available') return state;
    return compareRung(rung, entry.rung) > 0 ? 'narrowOnly' : 'available';
}

export function agentChoice(entry: ResolvedLadderEntry, rung: TrustRung): AgentRungChoice {
    const state = agentCellState(entry, rung);
    if (state === 'aboveLimit') {
        return isNeverAvailable(entry) ? { kind: 'money' } : { kind: 'ceiling' };
    }
    if (state === 'narrowOnly') return { kind: 'narrowOnly' };
    if (state === 'notOffered') return { kind: 'none' };
    if (state === 'current') return { kind: 'none' };
    return { kind: 'narrow', rung };
}

/** True when a rung was chosen for this agent itself, and not for the whole workspace. */
export function isSetHere(entry: ResolvedLadderEntry): boolean {
    return entry.decidedBy === 'agent';
}

export function countSetHere(ladder: ResolvedLadder): number {
    return ladder.entries.filter(isSetHere).length;
}

/**
 * True when the agent asks nobody once its own rung is gone: the workspace allows Auto, or has
 * only a starting setting, which nothing enforces yet. Not knowing counts as yes.
 */
export function isFreeWithoutOwnRung(
    workspace: ResolvedLadder,
    category: LadderedActionCategory,
): boolean {
    const entry = workspace.entries.find((row) => row.category === category);
    if (!entry) return true;
    if (entry.rung === 'auto') return true;
    return !entry.enforced;
}
