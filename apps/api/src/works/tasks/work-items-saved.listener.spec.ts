import { WorkItemsSavedListener } from './work-items-saved.listener';

jest.mock('@ever-works/agent/cache', () => ({ CacheEntryRepository: class {} }));
jest.mock('@ever-works/agent/events', () => ({
    WorkItemsSavedEvent: class {
        static readonly EVENT_NAME = 'work.items.saved';
    },
}));

describe('WorkItemsSavedListener', () => {
    it('drops the cached reads of the Work, so the page shows the saved items', async () => {
        const deleteUnscopedEntriesLike = jest.fn().mockResolvedValue(undefined);
        const listener = new WorkItemsSavedListener({
            typeormAdapter: { deleteUnscopedEntriesLike },
        } as never);

        await listener.clearCachedReads({ workId: 'work-1' } as never);

        expect(deleteUnscopedEntriesLike).toHaveBeenCalledWith('work-1');
    });

    it('does not fail the run when the cache does not answer', async () => {
        const listener = new WorkItemsSavedListener({
            typeormAdapter: {
                deleteUnscopedEntriesLike: jest.fn().mockRejectedValue(new Error('gone')),
            },
        } as never);

        await expect(
            listener.clearCachedReads({ workId: 'work-1' } as never),
        ).resolves.toBeUndefined();
    });
});
