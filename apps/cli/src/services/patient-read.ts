import { isAxiosError } from 'axios';
import { refusedStatus } from '../utils/platform-command';
import { CommandRefusal } from '../utils/script-command';
import { wait } from '../utils/wait';

const POLL_INTERVAL = 3000;
/** About a minute without an answer, enough for the platform to restart. */
const MAX_MISSED_READS = 20;

/** A refusal is final; no answer, a busy platform and a restarting one are worth another try. */
function isWorthAnotherTry(error: unknown): boolean {
    const status = refusedStatus(error);
    if (status === null) {
        return isAxiosError(error);
    }
    return status === 429 || status >= 500;
}

/**
 * Something on the platform that a command watches until it ends. It misses an answer now and
 * then without giving up.
 */
export class PatientReader<T> {
    private readonly startedAt = Date.now();
    private missedReads = 0;

    constructor(
        private readonly read: () => Promise<T>,
        /** Null waits until the end. */
        private readonly timeoutMs: number | null,
        /** What the command says when the time is over. */
        private readonly lateMessage: string,
        private readonly details: Record<string, unknown>,
    ) {}

    /** The next answer, or null when this one was missed. */
    async next(): Promise<T | null> {
        try {
            const answer = await this.read();
            this.missedReads = 0;
            return answer;
        } catch (error) {
            this.missedReads += 1;
            if (this.missedReads > MAX_MISSED_READS || !isWorthAnotherTry(error)) {
                throw error;
            }
            return null;
        }
    }

    /** Waits before the next answer, or stops when the time is over. */
    async pause(): Promise<void> {
        const isTooLate = this.timeoutMs !== null && Date.now() - this.startedAt >= this.timeoutMs;
        if (isTooLate) {
            throw new CommandRefusal('timeout', this.lateMessage, this.details);
        }
        await wait(POLL_INTERVAL);
    }
}
