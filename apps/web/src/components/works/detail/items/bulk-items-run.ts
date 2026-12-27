import type { BulkItemsFailure } from '@/lib/api/types-only';

/** Each item is a commit of its own, so a larger group could keep one request open for minutes. */
export const BULK_GROUP_SIZE = 5;

/** The API takes ten of these calls a minute. */
export const BULK_CALL_INTERVAL_MS = 6_500;

type BulkCall = (slugs: string[]) => Promise<{ failures: BulkItemsFailure[] }>;

type BulkRun = {
    slugs: readonly string[];
    call: BulkCall;
    /** Called after each group, with the items of it that were changed. */
    onGroupDone: (group: string[], changed: string[]) => void;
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

function failuresOf(slugs: readonly string[], error: unknown): BulkItemsFailure[] {
    const message = error instanceof Error ? error.message : String(error);
    return slugs.map((item_slug) => ({ item_slug, message }));
}

/**
 * Change the items group by group and answer the ones that could not be changed, with the reason.
 * A call that never got an answer ends the run: the groups after it stay as they are.
 */
export async function runBulkItems({
    slugs,
    call,
    onGroupDone,
    wait = pause,
}: BulkRun): Promise<BulkItemsFailure[]> {
    const failures: BulkItemsFailure[] = [];
    const groups = groupsOf(slugs);
    for (const [index, group] of groups.entries()) {
        const startedAt = Date.now();
        let groupFailures: BulkItemsFailure[];
        try {
            groupFailures = (await call(group)).failures;
        } catch (error) {
            const left = groups.slice(index).flat();
            return [...failures, ...failuresOf(left, error)];
        }
        const failed = new Set(groupFailures.map((failure) => failure.item_slug));
        failures.push(...groupFailures);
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
