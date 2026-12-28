import type { Work } from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import { wait } from '../../utils/wait';

const POLL_INTERVAL = 5000;
const MAX_FAILED_READS = 3;

/** The API could not be reached or broke down. Any other refusal stays the same when asked again. */
function isOutage(error: any): boolean {
    const status = error.response?.status;
    return !status || status >= 500;
}

/**
 * Reads the Work every five seconds until `endOf` answers something else than null. What runs on
 * the server goes on when a read in between fails, so only the third failure in a row ends the
 * watching. The first read has to work.
 */
export async function watchWork<T>(workId: string, endOf: (work: Work) => T | null): Promise<T> {
    let { work } = await getApiService().getWork(workId);
    let failedReads = 0;
    while (true) {
        const end = endOf(work);
        if (end) {
            return end;
        }
        await wait(POLL_INTERVAL);
        try {
            ({ work } = await getApiService().getWork(workId));
            failedReads = 0;
        } catch (error) {
            failedReads += 1;
            const isOver = !isOutage(error) || failedReads >= MAX_FAILED_READS;
            if (isOver) {
                throw error;
            }
        }
    }
}
