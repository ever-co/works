/** What a record about a run says: that it began, or how it ended. */
export type RunActivityMoment = 'started' | 'ended';

/** The `ingestEventId` of that record: a run has one of each. */
export function runActivityKey(runId: string, moment: RunActivityMoment): string {
    return `run:${runId}:${moment}`;
}
