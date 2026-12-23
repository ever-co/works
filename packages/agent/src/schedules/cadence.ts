/**
 * Schedules ("Cadence") — provider-agnostic cadence → human-text + next-run
 * helpers. Kept server-side so every client (web, MCP) gets identical
 * strings (spec §4.4). Pure functions, never throw — malformed input
 * falls back to the raw string / null.
 */
import { RRule } from 'rrule';
import { parseCron } from '../missions/cron-matcher';
import { computeNextHeartbeat } from '../agents/heartbeat-cron';
import { WorkScheduleCadence } from '../entities/types';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad(value: string | number): string {
    return String(value).padStart(2, '0');
}

function capitalize(text: string): string {
    if (!text) return text;
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** An hourly cadence runs on the full hour unless its cron names another minute. */
function atMinute(text: string, minute: string): string {
    const value = Number(minute);
    return value === 0 ? text : `${text} at minute ${value}`;
}

/**
 * Best-effort cron → human text for the well-known cadences the platform
 * produces (minutely / hourly / daily / weekly / monthly). Anything more
 * exotic falls back to the raw 5-field expression rather than guessing.
 */
export function describeCron(expr: string | null | undefined): string {
    if (!expr) return '';
    const trimmed = expr.trim();
    if (trimmed.toLowerCase() === 'manual') return 'Manual';
    const parts = trimmed.split(/\s+/);
    if (parts.length !== 5) return trimmed;
    // Validate field ranges up-front so a malformed expression (out-of-range
    // value, zero step, etc. — e.g. '0 9 * * 8', '*/0 * * * *', '99 99 * * *')
    // falls back to the raw string rather than getting a plausible-but-wrong
    // friendly label. Raw is the documented fallback.
    try {
        parseCron(trimmed);
    } catch {
        return trimmed;
    }
    const [min, hour, dom, month, dow] = parts;
    const isLiteral = (token: string) => /^\d+$/.test(token);

    const allWild = dom === '*' && month === '*' && dow === '*';

    if (min === '*' && hour === '*' && allWild) return 'Every minute';

    const minStep = /^\*\/(\d+)$/.exec(min);
    if (minStep && hour === '*' && allWild) {
        const n = Number(minStep[1]);
        return n === 1 ? 'Every minute' : `Every ${n} minutes`;
    }

    if (isLiteral(min) && hour === '*' && allWild) return atMinute('Every hour', min);

    const hourStep = /^\*\/(\d+)$/.exec(hour);
    if (isLiteral(min) && hourStep && allWild) {
        const n = Number(hourStep[1]);
        const text = n === 1 ? 'Every hour' : `Every ${n} hours`;
        return atMinute(text, min);
    }

    if (isLiteral(min) && isLiteral(hour) && dom === '*' && month === '*' && dow === '*') {
        return `Every day at ${pad(hour)}:${pad(min)}`;
    }

    if (isLiteral(min) && isLiteral(hour) && dom === '*' && month === '*' && isLiteral(dow)) {
        const day = WEEKDAYS[Number(dow) % 7] ?? `day ${dow}`;
        return `Every ${day} at ${pad(hour)}:${pad(min)}`;
    }

    if (isLiteral(min) && isLiteral(hour) && isLiteral(dom) && month === '*' && dow === '*') {
        return `Monthly on day ${dom} at ${pad(hour)}:${pad(min)}`;
    }

    return trimmed;
}

/**
 * RRULE → human text via the `rrule` library's own `.toText()`. Falls
 * back to the raw rule string when the rule can't be parsed.
 */
export function describeRrule(rule: string | null | undefined): string {
    if (!rule) return '';
    try {
        return capitalize(RRule.fromString(rule).toText());
    } catch {
        return rule;
    }
}

/** Map a `WorkScheduleCadence` enum value to a human label. */
export function describeWorkCadence(
    cadence: WorkScheduleCadence | string | null | undefined,
): string {
    switch (cadence) {
        case WorkScheduleCadence.HOURLY:
            return 'Every hour';
        case WorkScheduleCadence.EVERY_3_HOURS:
            return 'Every 3 hours';
        case WorkScheduleCadence.EVERY_8_HOURS:
            return 'Every 8 hours';
        case WorkScheduleCadence.EVERY_12_HOURS:
            return 'Every 12 hours';
        case WorkScheduleCadence.DAILY:
            return 'Every day';
        case WorkScheduleCadence.WEEKLY:
            return 'Every week';
        case WorkScheduleCadence.MONTHLY:
            return 'Every month';
        default:
            return cadence ? String(cadence) : '';
    }
}

/**
 * Cadence label for event-driven sources (inbound triggers). They have
 * no timer at all — an external system decides when they fire — so the
 * label is a fixed phrase rather than a derived schedule.
 */
export function describeEventDriven(): string {
    return 'On event';
}

/** Human label for an N-minute polling interval. */
export function describeIntervalMinutes(minutes: number | null | undefined): string {
    if (!minutes || minutes <= 0) return '';
    if (minutes === 1) return 'Every minute';
    if (minutes % 60 === 0) {
        const hours = minutes / 60;
        return hours === 1 ? 'Every hour' : `Every ${hours} hours`;
    }
    return `Every ${minutes} minutes`;
}

/**
 * Compute the next UTC fire time strictly after `from` for a 5-field cron
 * expression, with the search Agent schedules use (built on the Mission tick
 * worker's `parseCron`, so the semantics match exactly). It looks as far
 * ahead as an Agent schedule does and skips a day that cannot match in one
 * step, so a yearly Mission shows its next run. Returns an ISO string, or
 * null when the expression is invalid or does not fire in that window.
 */
export function computeNextCronFire(expr: string | null | undefined, from: Date): string | null {
    if (!expr) return null;
    const next = computeNextHeartbeat(expr, from);
    if (!next) return null;
    return next.toISOString();
}
