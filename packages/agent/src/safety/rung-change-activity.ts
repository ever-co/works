import type {
    AutonomyGrantScopeType,
    LadderedActionCategory,
    ResolvedLadder,
    TrustRung,
} from '@ever-works/contracts';
import {
    ActivityActionType,
    ActivityStatus,
    type CreateActivityLogDto,
} from '../entities/activity-log.types';
import { sanitizeName } from '../utils/sanitize.util';
import { redactSecrets } from '../utils/secret-scan';
import { ladderEntry } from './trust-ladder';

/** The dotted `action` of the record a changed level leaves behind. */
export const SAFETY_RUNG_CHANGED_ACTION = 'safety.rung.changed';

/** How much of the person's note the record keeps. */
export const SAFETY_RUNG_NOTE_MAX_CHARS = 300;

/** `activity_log.summary` is a varchar(500). */
const SUMMARY_MAX_CHARS = 500;

/** The level in force for one kind of work; `enforced: false` is a starting setting nobody chose. */
export interface RungInForce {
    rung: TrustRung;
    enforced: boolean;
}

/**
 * One side of a change as a person reads it. `start` is a starting setting that
 * happens to show the same level as the other side, where the change is that it
 * holds now, or no longer does. `unreadable` is a ladder that could not be read
 * after the change was stored.
 */
type RungLabel = TrustRung | 'start' | 'unreadable';

export interface RungChange {
    ownerUserId: string;
    scopeType: AutonomyGrantScopeType;
    scopeId: string;
    category: LadderedActionCategory;
    before: RungInForce | null;
    after: RungInForce | null;
    /** The Agent's name when the change is for one Agent and it could be read. */
    agentName?: string | null;
    note?: string | null;
}

const RUNG_WORDS: Readonly<Record<RungLabel, string>> = {
    off: 'Off',
    draft: 'Draft',
    ask: 'Ask',
    auto: 'Auto',
    start: 'the starting setting',
    unreadable: 'another level',
};

/** The English names of `dashboard.settings.safety.category.*`, for the stored summary. */
const CATEGORY_WORDS: Readonly<Record<LadderedActionCategory, string>> = {
    'read.external': 'Browse the web',
    'write.internal': 'Write inside the workspace',
    'write.destructive': 'Delete without a copy',
    'message.internal': 'Message my team',
    'message.external': 'Email people outside',
    'publish.external': 'Publish or merge',
    'spend.metered': 'Spend credits',
    'spend.commitment': 'Buy, refund, move money',
    'access.grant': 'Widen its own access',
    'machine.run': 'Run commands on a computer',
    'machine.admin': 'Change a computer',
    'agent.fanout': 'Hire agents, set schedules',
};

/** What is in force for one kind of work, or `null` when the ladder could not be read. */
export function rungInForce(
    ladder: ResolvedLadder,
    category: LadderedActionCategory,
): RungInForce | null {
    if (ladder.safeMode) return null;
    const entry = ladderEntry(ladder, category);
    if (!entry) return null;
    return { rung: entry.rung, enforced: entry.enforced };
}

function labelFor(side: RungInForce | null, other: RungInForce | null): RungLabel {
    if (!side) return 'unreadable';
    const showsTheSameLevel = side.rung === other?.rung;
    if (showsTheSameLevel && !side.enforced) return 'start';
    return side.rung;
}

/** The note as it may be stored: one line, credentials taken out, cut to its limit. */
function storableNote(note: string | null | undefined): string | null {
    if (typeof note !== 'string') return null;
    const cleaned = redactSecrets(note).cleaned ?? '';
    return sanitizeName(cleaned, SAFETY_RUNG_NOTE_MAX_CHARS) || null;
}

function summaryOf(change: RungChange, before: RungLabel, after: RungLabel, note: string | null) {
    const category = CATEGORY_WORDS[change.category];
    const parts = [
        `Safety: “${category}” changed from ${RUNG_WORDS[before]} to ${RUNG_WORDS[after]}`,
    ];
    if (change.scopeType === 'agent') {
        parts.push(change.agentName ? ` for ${change.agentName}` : ' for one Agent');
    }
    if (note) parts.push(`: ${note}`);
    return Array.from(parts.join('')).slice(0, SUMMARY_MAX_CHARS).join('');
}

/**
 * The activity record of one changed level, or `null` when what is in force did
 * not change (the same level chosen again).
 */
export function rungChangeActivity(change: RungChange): CreateActivityLogDto | null {
    const before = labelFor(change.before, change.after);
    const after = labelFor(change.after, change.before);
    const isUnchanged = before === after && before !== 'unreadable';
    if (isUnchanged) return null;

    const note = storableNote(change.note);
    const details: Record<string, string> = {
        category: change.category,
        before,
        after,
        scopeType: change.scopeType,
    };
    if (note) details.note = note;
    if (change.scopeType === 'agent') {
        // The pair the Live Feed opens the Agent from.
        details.resourceType = 'agent';
        details.resourceId = change.scopeId;
        if (change.agentName) details.agentName = change.agentName;
    }
    return {
        userId: change.ownerUserId,
        actionType: ActivityActionType.SAFETY_RUNG_CHANGED,
        action: SAFETY_RUNG_CHANGED_ACTION,
        status: ActivityStatus.COMPLETED,
        summary: summaryOf(change, before, after, note),
        details,
        actorKind: 'user',
    };
}
