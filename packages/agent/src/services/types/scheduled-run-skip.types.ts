/** Why a scheduled update starts nothing. */
export type ScheduledRunSkipReason = 'work_paused' | 'plan' | 'account_cap';

export interface ScheduledRunSkip {
    reason: ScheduledRunSkipReason;
    /** What the record of the run says. */
    record: string;
    /** The sentence for a person who pressed "Run now". */
    message: string;
}
