import { Logger } from '@nestjs/common';
import { commitAndPushChange, type CheckoutChange } from './git-push.utils';

const REFUSED =
    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.';

function makeFacade(overrides: Record<string, jest.Mock> = {}) {
    return {
        resolveRef: jest.fn().mockResolvedValue('sha-before'),
        getCurrentBranch: jest.fn().mockResolvedValue('main'),
        resetBranchTo: jest.fn().mockResolvedValue(undefined),
        commit: jest.fn().mockResolvedValue('sha-new'),
        push: jest.fn().mockResolvedValue(undefined),
        pull: jest.fn().mockResolvedValue(undefined),
        ...overrides,
    };
}

function makeChange(writeAndStage = jest.fn().mockResolvedValue('written')) {
    const change: CheckoutChange<string> = {
        provider: 'github',
        dir: '/tmp/data',
        committer: { name: 'Paula', email: 'paula@example.com' },
        gitOptions: { providerId: 'github', userId: 'owner-1' },
        writeAndStage,
        commitMessage: (written) => `Save ${written}`,
    };
    return { change, writeAndStage };
}

describe('commitAndPushChange', () => {
    beforeEach(() => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('commits and pushes what was written', async () => {
        const facade = makeFacade();
        const { change } = makeChange();

        const written = await commitAndPushChange(facade as never, change);

        expect(written).toBe('written');
        expect(facade.commit).toHaveBeenCalledWith(
            'github',
            '/tmp/data',
            'Save written',
            change.committer,
        );
        expect(facade.push).toHaveBeenCalledWith({ dir: '/tmp/data' }, change.gitOptions);
        expect(facade.resetBranchTo).not.toHaveBeenCalled();
    });

    it('takes a refused commit back, pulls, writes again and pushes once more', async () => {
        const facade = makeFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
        });
        const { change, writeAndStage } = makeChange();

        await commitAndPushChange(facade as never, change);

        expect(facade.resetBranchTo).toHaveBeenCalledWith(
            'github',
            '/tmp/data',
            'main',
            'sha-before',
        );
        expect(facade.pull).toHaveBeenCalledWith('/tmp/data', change.committer, change.gitOptions);
        expect(writeAndStage).toHaveBeenCalledTimes(2);
        expect(facade.push).toHaveBeenCalledTimes(2);
    });

    it('leaves no commit behind when the second push is refused too', async () => {
        const facade = makeFacade({
            resolveRef: jest
                .fn()
                .mockResolvedValueOnce('sha-before')
                .mockResolvedValue('sha-pulled'),
            push: jest.fn().mockRejectedValue(new Error(REFUSED)),
        });
        const { change } = makeChange();

        await expect(commitAndPushChange(facade as never, change)).rejects.toThrow(REFUSED);

        expect(facade.push).toHaveBeenCalledTimes(2);
        expect(facade.resetBranchTo).toHaveBeenLastCalledWith(
            'github',
            '/tmp/data',
            'main',
            'sha-pulled',
        );
    });

    it('takes the commit back without trying again when the push fails for another reason', async () => {
        const facade = makeFacade({
            push: jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
        });
        const { change } = makeChange();

        await expect(commitAndPushChange(facade as never, change)).rejects.toThrow('403');

        expect(facade.resetBranchTo).toHaveBeenCalledTimes(1);
        expect(facade.pull).not.toHaveBeenCalled();
    });

    it('still answers the push error when the commit cannot be taken back', async () => {
        const facade = makeFacade({
            push: jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
            resetBranchTo: jest.fn().mockRejectedValue(new Error('locked')),
        });
        const { change } = makeChange();

        await expect(commitAndPushChange(facade as never, change)).rejects.toThrow('403');
    });

    it('leaves the checkout as it is when the provider cannot tell where HEAD was', async () => {
        const facade = makeFacade({
            resolveRef: jest.fn().mockResolvedValue(null),
            push: jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
        });
        const { change } = makeChange();

        await expect(commitAndPushChange(facade as never, change)).rejects.toThrow('403');

        expect(facade.resetBranchTo).not.toHaveBeenCalled();
    });
});
