import { GitFacadeService } from '../git.facade';

function makeFacade(plugin: Record<string, unknown>) {
    const facade = new GitFacadeService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
    );
    Object.assign(facade, { getPlugin: jest.fn().mockResolvedValue({ id: 'github', ...plugin }) });
    return facade;
}

describe('GitFacadeService — isInHistoryOf', () => {
    it('answers true when the commit is where the two commits meet', async () => {
        const findMergeBase = jest.fn().mockResolvedValue('sha-item');
        const facade = makeFacade({ hasCommit: jest.fn().mockResolvedValue(true), findMergeBase });

        await expect(
            facade.isInHistoryOf('github', '/tmp/data', 'sha-item', 'sha-head'),
        ).resolves.toBe(true);
        expect(findMergeBase).toHaveBeenCalledWith('/tmp/data', ['sha-item', 'sha-head']);
    });

    it('answers false when the history of the head went another way', async () => {
        const facade = makeFacade({
            hasCommit: jest.fn().mockResolvedValue(true),
            findMergeBase: jest.fn().mockResolvedValue('sha-before'),
        });

        await expect(
            facade.isInHistoryOf('github', '/tmp/data', 'sha-item', 'sha-head'),
        ).resolves.toBe(false);
    });

    it('answers false without looking further when the checkout does not have the commit', async () => {
        const findMergeBase = jest.fn();
        const facade = makeFacade({ hasCommit: jest.fn().mockResolvedValue(false), findMergeBase });

        await expect(
            facade.isInHistoryOf('github', '/tmp/data', 'sha-item', 'sha-head'),
        ).resolves.toBe(false);
        expect(findMergeBase).not.toHaveBeenCalled();
    });

    it('answers null for a provider without the history reads', async () => {
        const facade = makeFacade({ hasCommit: jest.fn() });

        await expect(
            facade.isInHistoryOf('github', '/tmp/data', 'sha-item', 'sha-head'),
        ).resolves.toBeNull();
    });
});
