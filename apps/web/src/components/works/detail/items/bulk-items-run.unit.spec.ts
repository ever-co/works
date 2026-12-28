import { describe, expect, it, vi } from 'vitest';
import { BULK_GROUP_SIZE, runBulkItems } from './bulk-items-run';

const SLUGS = Array.from({ length: BULK_GROUP_SIZE + 2 }, (_, index) => `item-${index}`);
const FIRST_GROUP = SLUGS.slice(0, BULK_GROUP_SIZE);
const SECOND_GROUP = SLUGS.slice(BULK_GROUP_SIZE);
const noAnswerText = 'The items could not be changed';

function setUp(call: (slugs: string[]) => Promise<{ failures: never[] | object[] }>) {
    const onGroupDone = vi.fn();
    const wait = vi.fn().mockResolvedValue(undefined);
    const run = runBulkItems({
        slugs: SLUGS,
        call: call as never,
        onGroupDone,
        noAnswerText,
        wait,
    });
    return { run, onGroupDone, wait };
}

describe('changing several items', () => {
    it('goes group by group and leaves room between the calls the API counts', async () => {
        const call = vi.fn().mockResolvedValue({ failures: [] });
        const { run, onGroupDone, wait } = setUp(call);

        expect(await run).toEqual([]);
        expect(call.mock.calls).toEqual([[FIRST_GROUP], [SECOND_GROUP]]);
        expect(onGroupDone).toHaveBeenLastCalledWith(SECOND_GROUP, SECOND_GROUP);
        expect(wait).toHaveBeenCalledTimes(1);
    });

    it('goes on after an item that failed and answers it with the reason', async () => {
        const failure = { item_slug: 'item-1', message: 'Not found' };
        const call = vi
            .fn()
            .mockResolvedValueOnce({ failures: [failure] })
            .mockResolvedValue({ failures: [] });
        const { run, onGroupDone } = setUp(call);

        expect(await run).toEqual([failure]);
        const changed = FIRST_GROUP.filter((slug) => slug !== 'item-1');
        expect(onGroupDone.mock.calls).toEqual([
            [FIRST_GROUP, changed],
            [SECOND_GROUP, SECOND_GROUP],
        ]);
    });

    it('stops when a call gets no answer and names every item that was not changed', async () => {
        const call = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        const { run, onGroupDone } = setUp(call);

        const failures = await run;
        expect(failures.map((failure) => failure.item_slug)).toEqual(SLUGS);
        expect(failures[0].message).toBe(noAnswerText);
        expect(call).toHaveBeenCalledTimes(1);
        expect(onGroupDone).not.toHaveBeenCalled();
    });

    it('stops when the server says that a whole call was refused', async () => {
        const call = vi
            .fn()
            .mockResolvedValueOnce({ failures: [] })
            .mockResolvedValue({ failures: [], refusal: 'The server does not answer' });
        const slugs = [...SLUGS, 'later-1', 'later-2', 'later-3', 'later-4'];
        const onGroupDone = vi.fn();
        const wait = vi.fn().mockResolvedValue(undefined);

        const failures = await runBulkItems({ slugs, call, onGroupDone, noAnswerText, wait });
        const left = slugs.slice(BULK_GROUP_SIZE);
        expect(failures).toEqual(
            left.map((item_slug) => ({ item_slug, message: 'The server does not answer' })),
        );
        expect(call).toHaveBeenCalledTimes(2);
        expect(onGroupDone).toHaveBeenCalledTimes(1);
    });
});
