import {
    HELD_ACTION_DAYS,
    HELD_ACTION_REMINDER_DAYS,
    HELD_TOOL_CALL_PROPOSAL_KIND,
    isHeldActionTool,
    type ActionCategory,
    type HeldActionTool,
} from '@ever-works/contracts';
import type {
    AgentActionProposal,
    AgentActionProposalActionType,
    AgentActionProposalPayload,
} from '../entities/agent-action-proposal.entity';
import { payloadDigest } from '../safety/payload-digest';
import { scanForSecrets } from '../utils/secret-scan';

/**
 * AW-24 FR-21: what is kept of a call the trust ladder stopped, so that the approval carries out
 * exactly it. A LEAF file: the run loop imports it without the approvals service.
 */

/** The kept content is one TEXT column, which holds 64 KB on MySQL. */
export const HELD_ACTION_MAX_BYTES = 60_000;

/** The database column of a title. */
const TITLE_MAX = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

const ACTION_TYPES: Readonly<Record<HeldActionTool, AgentActionProposalActionType>> = {
    sendEmail: 'send_message',
    notifyChannel: 'send_message',
    commitToRepo: 'publish',
    openPullRequest: 'publish',
};

/** The state of the world the kept content was written for. */
export interface HeldActionFacts {
    /** Head commit of the branch the action works on; null when it has none yet. */
    branchHead?: string | null;
}

export interface HeldToolCallPayload extends AgentActionProposalPayload {
    kind: typeof HELD_TOOL_CALL_PROPOSAL_KIND;
    tool: HeldActionTool;
    /** The arguments of the call, unchanged. */
    args: Record<string, unknown>;
    /** The Task of the run, which some tools bind their work to. */
    heldTaskId: string | null;
    facts: HeldActionFacts;
}

export interface HoldActionInput {
    userId: string;
    agentId: string;
    runId: string | null;
    taskId?: string | null;
    tool: string;
    args: unknown;
    category: string | null;
    railId: string | null;
    rung: string | null;
    facts?: HeldActionFacts;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function isFilledList(value: unknown): value is unknown[] {
    return Array.isArray(value) && value.length > 0;
}

/** Whether the arguments say everything by themselves, without what the run had prepared. */
const COMPLETE: Readonly<Record<HeldActionTool, (args: Record<string, unknown>) => boolean>> = {
    sendEmail: (args) => {
        const hasContent = isText(args.bodyText) || isRecord(args.template);
        return isFilledList(args.to) && isText(args.subject) && hasContent;
    },
    notifyChannel: (args) => isText(args.channelId) && isText(args.text),
    // Without `files` it commits what earlier calls of the run had staged, which is gone later.
    commitToRepo: (args) => isText(args.message) && isFilledList(args.files),
    openPullRequest: (args) => isText(args.title) && isText(args.body) && isText(args.head),
};

/**
 * The content to keep, or null when it can't be: an incomplete call, one that is too large, or one
 * with a key or password in it, which is never stored.
 */
export function buildHeldToolCallPayload(
    input: Pick<HoldActionInput, 'tool' | 'args' | 'taskId' | 'facts'>,
): HeldToolCallPayload | null {
    const { tool, args } = input;
    if (!isHeldActionTool(tool) || !isRecord(args)) return null;
    if (!COMPLETE[tool](args)) return null;
    const payload: HeldToolCallPayload = {
        kind: HELD_TOOL_CALL_PROPOSAL_KIND,
        tool,
        args,
        heldTaskId: input.taskId ?? null,
        facts: input.facts ?? {},
    };
    let text: string;
    try {
        text = JSON.stringify(payload);
    } catch {
        return null;
    }
    if (Buffer.byteLength(text, 'utf8') > HELD_ACTION_MAX_BYTES) return null;
    if (scanForSecrets(text).length > 0) return null;
    // What is fingerprinted is what the database gives back.
    return JSON.parse(text) as HeldToolCallPayload;
}

export function isHeldToolCallPayload(value: unknown): value is HeldToolCallPayload {
    if (!isRecord(value)) return false;
    const isHeld = value.kind === HELD_TOOL_CALL_PROPOSAL_KIND && isHeldActionTool(value.tool);
    return isHeld && isRecord(value.args);
}

export function heldActionType(tool: HeldActionTool): AgentActionProposalActionType {
    return ACTION_TYPES[tool];
}

function firstOf(value: unknown): string {
    if (!Array.isArray(value)) return '';
    const [first, ...rest] = value.map(String);
    if (rest.length === 0) return first ?? '';
    return `${first} and ${rest.length} more`;
}

/** One line for the Inbox and the list of decisions, in English like every title an Agent files. */
export function heldActionTitle(payload: Pick<HeldToolCallPayload, 'tool' | 'args'>): string {
    const { tool, args } = payload;
    const titles: Record<HeldActionTool, string> = {
        sendEmail: `Send "${String(args.subject)}" to ${firstOf(args.to)}`,
        notifyChannel: `Send a message to a channel: ${String(args.text)}`,
        commitToRepo: `Commit "${String(args.message)}"`,
        openPullRequest: `Open the pull request "${String(args.title)}"`,
    };
    const title = titles[tool].replace(/\s+/g, ' ').trim();
    if (title.length <= TITLE_MAX) return title;
    return `${title.slice(0, TITLE_MAX - 1)}…`;
}

/** The same call of the same Agent has the same key, so a repeated one finds the open decision. */
export function heldActionSubjectKey(
    agentId: string,
    payload: Pick<HeldToolCallPayload, 'tool' | 'args'>,
): string {
    const digest = payloadDigest({ agentId, tool: payload.tool, args: payload.args });
    return `held:${payload.tool}:${digest}`;
}

export function heldActionExpiry(heldAt: Date): Date {
    return new Date(heldAt.getTime() + HELD_ACTION_DAYS * DAY_MS);
}

/** Whether the row is an action that still waits for its person. */
export function isWaitingHeldAction(
    row: Pick<AgentActionProposal, 'status' | 'executionState'>,
): boolean {
    return row.status === 'pending' && row.executionState === 'pending';
}

/** Its last day is over: nothing carries it out any more (FR-25). */
export function isOverdueHeldAction(
    row: Pick<AgentActionProposal, 'expiresAt'>,
    now: Date = new Date(),
): boolean {
    return row.expiresAt ? row.expiresAt.getTime() <= now.getTime() : false;
}

/** Due once, `HELD_ACTION_REMINDER_DAYS` after the action was stopped. */
export function needsHeldActionReminder(
    row: Pick<AgentActionProposal, 'expiresAt' | 'remindedAt'>,
    now: Date = new Date(),
): boolean {
    if (!row.expiresAt || row.remindedAt) return false;
    const daysAfterReminder = HELD_ACTION_DAYS - HELD_ACTION_REMINDER_DAYS;
    return row.expiresAt.getTime() - now.getTime() <= daysAfterReminder * DAY_MS;
}

export function fitsItsFingerprint(
    row: Pick<AgentActionProposal, 'payload' | 'payloadDigest'>,
): boolean {
    return Boolean(row.payloadDigest) && payloadDigest(row.payload) === row.payloadDigest;
}

/** What the decision row keeps next to the content. */
export interface HeldActionColumns {
    category: ActionCategory | null;
    railId: string | null;
    rung: string | null;
    payloadDigest: string;
    expiresAt: Date;
}
