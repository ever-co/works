import type { BulkItemsAnswer, BulkItemsFailure } from '@/lib/api/types-only';
import { readableErrorMessage } from '@/lib/readable-error-message';

/** Each item is a commit of its own, so a larger group could keep one request open for minutes. */
export const BULK_GROUP_SIZE = 5;

/** The API takes ten of these calls a minute. */
export const BULK_CALL_INTERVAL_MS = 6_500;

type BulkCall = (slugs: string[]) => Promise<BulkItemsAnswer>;

type BulkRun = {
    slugs: readonly string[];
    call: BulkCall;
    /** Called after each group, with the items of it that were changed. */
    onGroupDone: (group: string[], changed: string[]) => void;
    /** The reason to show when a call got no answer. */
    noAnswerText: string;
    wait?: (milliseconds: number) => Promise<void>;
};

function pause(milliseconds: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function groupsOf(slugs: readonly string[]): string[][] {
    const groups: string[][] = [];
    for (let start = 0; start < slugs.length; start += BULK_GROUP_SIZE) {
        groups.push(slugs.slice(start, start + BULK_GROUP_SIZE));
    }
    return groups;
}

/** A call that never reached the server is a refusal too. */
async function answerOf(
    call: BulkCall,
    group: string[],
    noAnswerText: string,
): Promise<BulkItemsAnswer> {
    try {
        return await call(group);
    } catch (error) {
        return { failures: [], refusal: readableErrorMessage(error, noAnswerText) };
    }
}

/**
 * Change the items group by group and answer the ones that could not be changed, with the reason.
 * A call that was refused or got no answer ends the run: the groups after it stay as they are.
 */
export async function runBulkItems({
    slugs,
    call,
    onGroupDone,
    noAnswerText,
    wait = pause,
}: BulkRun): Promise<BulkItemsFailure[]> {
    const failures: BulkItemsFailure[] = [];
    const groups = groupsOf(slugs);
    for (const [index, group] of groups.entries()) {
        const startedAt = Date.now();
        const answer = await answerOf(call, group, noAnswerText);
        const { refusal } = answer;
        if (refusal !== undefined) {
            const left = groups.slice(index).flat();
            return [...failures, ...left.map((item_slug) => ({ item_slug, message: refusal }))];
        }
        const failed = new Set(answer.failures.map((failure) => failure.item_slug));
        failures.push(...answer.failures);
        const changed = group.filter((slug) => !failed.has(slug));
        onGroupDone(group, changed);

        const isLast = index === groups.length - 1;
        const rest = startedAt + BULK_CALL_INTERVAL_MS - Date.now();
        if (!isLast && rest > 0) {
            await wait(rest);
        }
    }
    return failures;
}
