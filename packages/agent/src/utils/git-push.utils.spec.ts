import { Logger } from '@nestjs/common';
import { commitAndPushChange, hasUnsentCommit, type CheckoutChange } from './git-push.utils';

const REFUSED =
    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.';

/** A git layer whose HEAD moves as git's does: a commit, a pull and a reset each set it. */
function makeFacade(overrides: Record<string, jest.Mock> = {}) {
    let head: string | null = 'sha-before';
    let commits = 0;
    return {
        resolveRef: jest.fn(async () => head),
        getCurrentBranch: jest.fn().mockResolvedValue('main'),
        resetBranchTo: jest.fn(
            async (_provider: string, _dir: string, _branch: string, sha: string) => {
                head = sha;
            },
        ),
        commit: jest.fn(async () => {
            commits += 1;
            head = `sha-new-${commits}`;
            return head;
        }),
        push: jest.fn().mockResolvedValue(undefined),
        pull: jest.fn(async () => {
            head = 'sha-pulled';
        }),
        cloneOrPull: jest.fn(async () => {
            head = 'sha-cloned';
            return '/tmp/data';
        }),
        removeLocalDir: jest.fn().mockResolvedValue(undefined),
        isInHistoryOf: jest.fn().mockResolvedValue(null),
        ...overrides,
    };
}

/** Writes the change in `data/atlas`, as an item call does in its own folder. */
function writesAtlas() {
    return jest.fn(async (touched: string[]) => {
        touched.push('data/atlas');
        return 'written';
    });
}

function makeChange(writeAndStage = writesAtlas()) {
    const change: CheckoutChange<string> = {
        provider: 'github',
        owner: 'acme',
        repo: 'field-notes-data',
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
            ['data/atlas'],
        );
        expect(facade.pull).toHaveBeenCalledWith('/tmp/data', change.committer, change.gitOptions);
        expect(writeAndStage).toHaveBeenCalledTimes(2);
        expect(facade.push).toHaveBeenCalledTimes(2);
    });

    it('leaves no commit behind when the second push is refused too', async () => {
        const facade = makeFacade({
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
            ['data/atlas'],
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

    it('drops the checkout of a repository without a commit when its push fails', async () => {
        const facade = makeFacade({
            resolveRef: jest.fn().mockResolvedValue(null),
            push: jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
        });
        const { change } = makeChange();

        await expect(commitAndPushChange(facade as never, change)).rejects.toThrow('403');

        expect(facade.removeLocalDir).toHaveBeenCalledWith('github', 'acme', 'field-notes-data');
        expect(facade.resetBranchTo).not.toHaveBeenCalled();
    });

    it('clones a repository without a commit again before it pushes once more', async () => {
        const facade = makeFacade({
            resolveRef: jest.fn().mockResolvedValueOnce(null).mockResolvedValue('sha-cloned'),
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
        });
        const { change, writeAndStage } = makeChange();
        const onNewCheckout = jest.fn(async () => {
            expect(writeAndStage).toHaveBeenCalledTimes(1);
        });
        change.onNewCheckout = onNewCheckout;

        await commitAndPushChange(facade as never, change);

        expect(facade.removeLocalDir).toHaveBeenCalledTimes(1);
        expect(facade.cloneOrPull).toHaveBeenCalledWith(
            { owner: 'acme', repo: 'field-notes-data', committer: change.committer },
            change.gitOptions,
        );
        expect(onNewCheckout).toHaveBeenCalledWith('/tmp/data');
        expect(facade.pull).not.toHaveBeenCalled();
        expect(writeAndStage).toHaveBeenCalledTimes(2);
    });

    it('pushes the change again, as it is, when somebody committed on top of it', async () => {
        const facade = makeFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            isInHistoryOf: jest.fn().mockResolvedValue(true),
        });
        const { change, writeAndStage } = makeChange(
            jest.fn(async (touched: string[]) => {
                touched.push('data/atlas');
                facade.resolveRef.mockResolvedValue('sha-of-a-generation');
                return 'written';
            }),
        );

        await expect(commitAndPushChange(facade as never, change)).resolves.toBe('written');

        expect(facade.isInHistoryOf).toHaveBeenCalledWith(
            'github',
            '/tmp/data',
            'sha-new-1',
            'sha-of-a-generation',
        );
        expect(facade.resetBranchTo).not.toHaveBeenCalled();
        expect(facade.pull).toHaveBeenCalledTimes(1);
        expect(facade.push).toHaveBeenCalledTimes(2);
        expect(writeAndStage).toHaveBeenCalledTimes(1);
    });

    it('writes the change again when the checkout no longer holds its refused commit', async () => {
        const facade = makeFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            isInHistoryOf: jest.fn().mockResolvedValue(false),
        });
        const { change, writeAndStage } = makeChange(
            jest.fn(async (touched: string[]) => {
                touched.push('data/atlas');
                facade.resolveRef.mockResolvedValueOnce('sha-of-a-new-clone');
                return 'written';
            }),
        );

        await expect(commitAndPushChange(facade as never, change)).resolves.toBe('written');

        expect(facade.resetBranchTo).not.toHaveBeenCalled();
        expect(facade.pull).toHaveBeenCalledTimes(1);
        expect(writeAndStage).toHaveBeenCalledTimes(2);
    });

    it('leaves a commit made after the change where it is, and gives the error', async () => {
        const facade = makeFacade({
            push: jest.fn().mockRejectedValue(new Error(REFUSED)),
        });
        const { change } = makeChange(
            jest.fn(async (touched: string[]) => {
                touched.push('data/atlas');
                facade.resolveRef.mockResolvedValue('sha-of-a-generation');
                return 'written';
            }),
        );

        await expect(commitAndPushChange(facade as never, change)).rejects.toThrow(REFUSED);

        expect(facade.resetBranchTo).not.toHaveBeenCalled();
        expect(facade.pull).not.toHaveBeenCalled();
        expect(facade.push).toHaveBeenCalledTimes(1);
    });
});

describe('hasUnsentCommit', () => {
    /** A checkout on `branch` whose own tip and whose copy of the remote's tip are the given commits. */
    function checkoutWith(branch: string | null, local: string | null, remote: string | null) {
        return {
            getCurrentBranch: jest.fn().mockResolvedValue(branch),
            resolveRef: jest.fn(async (_provider: string, _dir: string, ref: string) => {
                if (ref === `refs/heads/${branch}`) {
                    return local;
                }
                return remote;
            }),
        };
    }

    it('answers yes for a commit the remote does not have', async () => {
        const facade = checkoutWith('main', 'sha-local', 'sha-remote');

        await expect(hasUnsentCommit(facade as never, 'github', '/tmp/data')).resolves.toBe(true);
        expect(facade.resolveRef).toHaveBeenCalledWith(
            'github',
            '/tmp/data',
            'refs/remotes/origin/main',
        );
    });

    it('answers yes for the first commit of a repository the remote has none of', async () => {
        const facade = checkoutWith('main', 'sha-local', null);

        await expect(hasUnsentCommit(facade as never, 'github', '/tmp/data')).resolves.toBe(true);
    });

    it.each([
        ['the remote has the same commit', 'main', 'sha-same', 'sha-same'],
        ['the branch has no commit yet', 'main', null, null],
        ['the checkout is on no branch', null, null, null],
    ])('answers no when %s', async (_case, branch, local, remote) => {
        const facade = checkoutWith(branch, local, remote);

        await expect(hasUnsentCommit(facade as never, 'github', '/tmp/data')).resolves.toBe(false);
    });
});
