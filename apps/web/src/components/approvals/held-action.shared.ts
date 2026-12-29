import {
    HELD_TOOL_CALL_PROPOSAL_KIND,
    isHeldActionProblem,
    isHeldActionTool,
    type HeldActionProblem,
    type HeldActionTool,
} from '@ever-works/contracts';
import type { AgentActionProposal } from '@/lib/api/agent-approvals';

/** The short values of a stopped action, in the order the card shows them. */
export const HELD_ACTION_LINES = [
    'to',
    'cc',
    'bcc',
    'subject',
    'channelId',
    'branch',
    'message',
    'title',
    'head',
    'base',
] as const;

export type HeldActionLine = (typeof HELD_ACTION_LINES)[number];

/** The arguments that hold the text itself. */
const BODY_KEYS: readonly string[] = ['bodyText', 'text', 'body'];

export interface HeldActionFile {
    path: string;
    body: string;
}

export interface HeldActionContent {
    tool: HeldActionTool;
    lines: Array<{ key: HeldActionLine; value: string }>;
    body: string | null;
    files: HeldActionFile[];
    /** Everything else that is sent with it, so nothing goes out unseen. */
    rest: Array<{ key: string; value: string }>;
}

export type HeldActionState =
    'waiting' | 'running' | 'done' | 'failed' | 'expired' | 'switchedOff' | 'rejected';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The platform kept it and carries it out: a payload alone may be written by a model. */
export function isHeldActionProposal(proposal: AgentActionProposal): boolean {
    const isKept = (proposal.executionState ?? 'not_required') !== 'not_required';
    return isKept && proposal.payload?.kind === HELD_TOOL_CALL_PROPOSAL_KIND;
}

function shown(value: unknown): string {
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
        return value.join(', ');
    }
    return JSON.stringify(value, null, 2) ?? '';
}

function isEmpty(value: unknown): boolean {
    const isEmptyList = Array.isArray(value) && value.length === 0;
    return value === undefined || value === null || value === '' || isEmptyList;
}

function filesOf(value: unknown): HeldActionFile[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter(isRecord)
        .map((file) => ({ path: shown(file.path), body: shown(file.body) }));
}

function isLine(key: string): key is HeldActionLine {
    return (HELD_ACTION_LINES as readonly string[]).includes(key);
}

export function heldActionContent(proposal: AgentActionProposal): HeldActionContent | null {
    const { tool, args } = proposal.payload ?? {};
    if (!isHeldActionTool(tool) || !isRecord(args)) return null;
    const filled = Object.entries(args).filter(([, value]) => !isEmpty(value));
    const bodies = filled.filter(([key]) => BODY_KEYS.includes(key));
    const others = filled.filter(
        ([key]) => !isLine(key) && !BODY_KEYS.includes(key) && key !== 'files',
    );
    return {
        tool,
        lines: HELD_ACTION_LINES.filter((key) => !isEmpty(args[key])).map((key) => ({
            key,
            value: shown(args[key]),
        })),
        body: bodies.length > 0 ? bodies.map(([, value]) => shown(value)).join('\n\n') : null,
        files: filesOf(args.files),
        rest: others.map(([key, value]) => ({ key, value: shown(value) })),
    };
}

/** A commit and a pull request are published, the other two are messages. */
export function publishes(tool: HeldActionTool): boolean {
    return tool === 'commitToRepo' || tool === 'openPullRequest';
}

export function heldActionState(proposal: AgentActionProposal): HeldActionState {
    const { executionState, status, decidedVia } = proposal;
    if (executionState === 'executed') return 'done';
    if (executionState === 'failed') return 'failed';
    if (executionState === 'expired') return 'expired';
    if (executionState === 'discarded') {
        return decidedVia === 'guardrail' ? 'switchedOff' : 'rejected';
    }
    if (status === 'approved') return 'running';
    return isOverdue(proposal) ? 'expired' : 'waiting';
}

/** A stopped action that nobody can approve any more: its last day is over. */
export function isHeldActionOver(proposal: AgentActionProposal): boolean {
    return isHeldActionProposal(proposal) && heldActionState(proposal) === 'expired';
}

/** The server takes no approval after the last day, and drops the action within minutes. */
function isOverdue({ expiresAt }: AgentActionProposal): boolean {
    return Boolean(expiresAt) && Date.parse(expiresAt ?? '') <= Date.now();
}

export function heldActionProblem(proposal: AgentActionProposal): HeldActionProblem | null {
    const code = proposal.executionError;
    return isHeldActionProblem(code) ? code : null;
}
