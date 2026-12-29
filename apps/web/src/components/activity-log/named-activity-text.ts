import type { ActivityLogEntry } from '@/lib/api/activity-log';

/**
 * Rows of Skills, Environments, schedules and connections. Their stored summary is English and may
 * name the record by its id and what happened by the type's code ("Skill 5f0c… — skill_installed").
 * The Log says the record's name and the name of the type instead.
 */

export type NamedActivityRow = Pick<
    ActivityLogEntry,
    'actionType' | 'action' | 'summary' | 'details' | 'agentName'
>;

/** Where the writers of these rows keep the name of the record. */
const NAME_DETAILS = ['skillTitle', 'ownerName', 'name', 'title'];

/** `<kind> <name or id> — <type>`, as these kinds are stored. */
const CODED_SUMMARY =
    /^(?:agent|skill|environment|schedule|task|mcp connection|model account|repository) (.+) — ([a-z_]+)$/i;

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export interface NamedActivity {
    /** `null` when the row does not say what the record is called. */
    name: string | null;
    /** A Skill's file that was added or removed. */
    file: { name: string; change: 'added' | 'removed' } | null;
}

function filledText(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    return value.trim().length > 0 ? value : null;
}

function nameInDetails(row: NamedActivityRow): string | null {
    for (const key of NAME_DETAILS) {
        const name = filledText(row.details?.[key]);
        if (name !== null) {
            return name;
        }
    }
    return null;
}

/** A row about an Agent whose type has no sentence of its own. */
function agentName(row: NamedActivityRow): string | null {
    const isAboutAgent = row.details?.resourceType === 'agent';
    return isAboutAgent ? filledText(row.agentName) : null;
}

function codedSubject(row: NamedActivityRow): string | null {
    const match = CODED_SUMMARY.exec(row.summary ?? '');
    if (match === null || match[2] !== row.actionType) {
        return null;
    }
    return match[1];
}

function nameInSummary(subject: string | null): string | null {
    if (subject === null || ID.test(subject)) {
        return null;
    }
    return filledText(subject.replace(/^"(.*)"$/, '$1'));
}

function skillFile(row: NamedActivityRow): NamedActivity['file'] {
    const name = filledText(row.details?.filename);
    const change = row.details?.change;
    const isKnownChange = change === 'added' || change === 'removed';
    if (name === null || !isKnownChange) {
        return null;
    }
    return { name, change };
}

/** Rows whose summary says no more than the type and the name; the others keep theirs. */
function saysOnlyWhat(row: NamedActivityRow): boolean {
    const resourceType = row.details?.resourceType;
    if (resourceType === 'skill' || resourceType === 'environment') {
        return true;
    }
    // The Task writers store a schedule's id too, but their summary says why or how often.
    const hasSchedule = filledText(row.details?.scheduleId) !== null;
    const hasOwner = filledText(row.details?.ownerName) !== null;
    const isScheduleControl = hasSchedule && hasOwner;
    return isScheduleControl && row.action === row.actionType;
}

export function namedActivity(row: NamedActivityRow): NamedActivity | null {
    const subject = codedSubject(row);
    if (subject === null && !saysOnlyWhat(row)) {
        return null;
    }
    const name = nameInDetails(row) ?? agentName(row) ?? nameInSummary(subject);
    return { name, file: skillFile(row) };
}
