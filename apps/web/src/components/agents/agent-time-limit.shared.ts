import {
    AGENT_RUN_TIME_LIMIT_MAX_SECONDS,
    AGENT_RUN_TIME_LIMIT_STEPS_SECONDS,
    effectiveRunTimeLimitSeconds,
    type AgentRunTimeLimitDefaults,
} from '@ever-works/contracts';

/** The two kinds of run a time limit applies to; each has its own default. */
export type TimedRunKind = 'scheduled' | 'task';

/** The time limit of an Agent as it is now, and whether the reader may change it. */
export interface AgentTimeLimit {
    ownSeconds: number | null;
    defaults: AgentRunTimeLimitDefaults;
    canEdit: boolean;
}

export type RaiseTimeLimitResult =
    { status: 'raised' | 'unchanged'; seconds: number } | { status: 'failed' };

type LimitValues = Pick<AgentTimeLimit, 'ownSeconds' | 'defaults'>;

/** What the next run of this kind gets. */
export function timeLimitInForce({ ownSeconds, defaults }: LimitValues, kind: TimedRunKind) {
    const isTask = kind === 'task';
    const defaultSeconds = isTask ? defaults.taskSeconds : defaults.scheduledSeconds;
    return effectiveRunTimeLimitSeconds(ownSeconds, defaultSeconds);
}

/**
 * The longer limits on offer. The Agent's own limit covers both kinds of run,
 * so a step that would shorten the other kind is no way to raise this one.
 */
export function longerTimeLimits(limit: LimitValues, kind: TimedRunKind): number[] {
    const otherKind: TimedRunKind = kind === 'task' ? 'scheduled' : 'task';
    const inForce = timeLimitInForce(limit, kind);
    const otherInForce = timeLimitInForce(limit, otherKind);
    return AGENT_RUN_TIME_LIMIT_STEPS_SECONDS.filter(
        (step) => step > inForce && step >= otherInForce,
    );
}

export function isLongestTimeLimit(seconds: number): boolean {
    return seconds >= AGENT_RUN_TIME_LIMIT_MAX_SECONDS;
}

const SECONDS_PER_MINUTE = 60;

/** The settings page asks for minutes; the API keeps seconds. */
export function secondsToMinutes(seconds: number | null | undefined): number | null {
    if (seconds === null || seconds === undefined) return null;
    return seconds / SECONDS_PER_MINUTE;
}

export function minutesToSeconds(minutes: number | null): number | null {
    if (minutes === null) return null;
    return Math.round(minutes * SECONDS_PER_MINUTE);
}
