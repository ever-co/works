import { WorksConfigRepositorySyncService } from '../services/works-config-repository-sync.service';
import { WorksConfigSyncFailedEvent } from '@src/events';
import { dataCheckoutOf, inTurnOnSharedCheckout } from '@src/utils/shared-checkout.utils';

jest.mock('@src/generators/data-generator/data-repository', () => ({
    DataRepository: { create: jest.fn().mockResolvedValue({ dir: '/tmp/data-repo' }) },
}));

const NOT_A_FAST_FORWARD =
    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.';

describe('WorksConfigRepositorySyncService', () => {
    // `workId` appears in every facade options object below on purpose. Without
    // it, GitFacade.resolveToken cannot reach its managed-storage short-circuit
    // — whose first line is `if (!options.workId) return null` — so it falls
    // through to a per-user credential lookup and demands a personal GitHub
    // account that a managed-storage user does not have by design.
    //
    // These assertions previously pinned the shape WITHOUT workId, i.e. exactly
    // the shape that made Work creation fail on production for every user on
    // managed "Ever Works Git" storage.
    const work = {
        id: 'dir-1',
        gitProvider: 'github',
        user: { id: 'owner-1' },
        getRepoOwner: jest.fn().mockReturnValue('ever-works'),
        getDataRepo: jest.fn().mockReturnValue('compare-cloud-pricing-data'),
        resolveCommitter: jest.fn().mockReturnValue({
            name: 'User One',
            email: 'user@example.com',
        }),
    };

    const createService = (
        changes: Array<{ path: string; status: string }> = [],
        workOverrides: { generationFinishedAt?: Date } = {},
    ) => {
        const workRepository = {
            findById: jest.fn().mockResolvedValue({ ...work, ...workOverrides }),
        };
        const gitFacade = {
            repositoryExists: jest.fn().mockResolvedValue(true),
            cloneOrPull: jest.fn().mockResolvedValue('/tmp/data-repo'),
            getStatus: jest.fn().mockResolvedValue(changes),
            addAll: jest.fn().mockResolvedValue(undefined),
            commit: jest.fn().mockResolvedValue('commit-sha'),
            pull: jest.fn().mockResolvedValue(undefined),
            push: jest.fn().mockResolvedValue(undefined),
            getCurrentBranch: jest.fn().mockResolvedValue('main'),
            resolveRef: jest.fn().mockResolvedValue('tip-of-main'),
        };
        const projection = {
            buildWriteRequest: jest.fn().mockResolvedValue({
                name: 'Compare Cloud Pricing',
                providers: { ai: 'openai' },
            }),
        };
        const writer = { writeToDataRepository: jest.fn().mockResolvedValue(undefined) };
        const eventEmitter = { emit: jest.fn() };

        return {
            service: new WorksConfigRepositorySyncService(
                workRepository as any,
                gitFacade as any,
                projection as any,
                writer as any,
                eventEmitter as any,
            ),
            gitFacade,
            projection,
            writer,
            eventEmitter,
        };
    };

    /**
     * The data repository and the sync's checkout of it, as lists of commits. The checkout stays
     * from one sync to the next, as the shared checkout does. Each push first lands the next
     * commit of `landingBeforePush` on the remote, as somebody else's push would.
     */
    const fakeDataRepository = (
        gitFacade: ReturnType<typeof createService>['gitFacade'],
        landingBeforePush: string[] = [],
    ) => {
        const remote = ['generation'];
        let local: string[] = [];
        let fetched: string[] = [];
        let isCloned = false;
        const pullRemote = async () => {
            const missing = remote.filter((commit) => !local.includes(commit));
            local.push(...missing);
            fetched = [...remote];
        };
        gitFacade.cloneOrPull.mockImplementation(async () => {
            if (isCloned) {
                await pullRemote();
                return '/tmp/data-repo';
            }
            isCloned = true;
            local = [...remote];
            fetched = [...remote];
            return '/tmp/data-repo';
        });
        gitFacade.getStatus.mockImplementation(async () => {
            const isWritten = local.includes('works.yml');
            if (isWritten) {
                return [];
            }
            return [{ path: '.works/works.yml', status: 'modified' }];
        });
        gitFacade.commit.mockImplementation(async () => {
            local.push('works.yml');
            return 'commit-sha';
        });
        gitFacade.pull.mockImplementation(pullRemote);
        gitFacade.resolveRef.mockImplementation(
            async (_providerId: string, _dir: string, ref: string) => {
                if (ref === 'refs/heads/main') {
                    return local.join(' ');
                }
                return fetched.join(' ');
            },
        );
        gitFacade.push.mockImplementation(async ({ force }: { force?: boolean }) => {
            const landing = landingBeforePush.shift();
            if (landing) {
                remote.push(landing);
            }
            const isFastForward = remote.every((commit) => local.includes(commit));
            if (!isFastForward && !force) {
                throw new Error(NOT_A_FAST_FORWARD);
            }
            remote.splice(0, remote.length, ...local);
            fetched = [...remote];
        });
        return remote;
    };

    it('writes projected .works/works.yml and skips commit when the repo is unchanged', async () => {
        const { service, gitFacade, projection, writer } = createService();

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'schedule_updated',
        });

        expect(projection.buildWriteRequest).toHaveBeenCalledWith(work);
        expect(writer.writeToDataRepository).toHaveBeenCalledWith({
            work,
            dataRepository: { dir: '/tmp/data-repo' },
            request: {
                name: 'Compare Cloud Pricing',
                providers: { ai: 'openai' },
            },
        });
        expect(gitFacade.addAll).not.toHaveBeenCalled();
        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it('commits and pushes when projected .works/works.yml changes the data repo', async () => {
        const { service, gitFacade } = createService([
            { path: '.works/works.yml', status: 'modified' },
        ]);

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(gitFacade.addAll).toHaveBeenCalledWith('github', '/tmp/data-repo');
        expect(gitFacade.commit).toHaveBeenCalledWith(
            'github',
            '/tmp/data-repo',
            'sync .works/works.yml after provider_changed',
            { name: 'User One', email: 'user@example.com' },
        );
        expect(gitFacade.pull).toHaveBeenCalledWith(
            '/tmp/data-repo',
            { name: 'User One', email: 'user@example.com' },
            { userId: 'user-1', providerId: 'github', workId: 'dir-1' },
        );
        expect(gitFacade.push).toHaveBeenCalledWith(
            { dir: '/tmp/data-repo' },
            { userId: 'user-1', providerId: 'github', workId: 'dir-1' },
        );
        expect(gitFacade.pull.mock.invocationCallOrder[0]).toBeLessThan(
            gitFacade.push.mock.invocationCallOrder[0],
        );
    });

    it("waits for the Work's turn on the shared copy before it pulls it", async () => {
        const { service, gitFacade } = createService([
            { path: '.works/works.yml', status: 'modified' },
        ]);
        let endSave: () => void = () => undefined;
        const saveMayEnd = new Promise<void>((resolve) => {
            endSave = resolve;
        });
        const save = inTurnOnSharedCheckout(dataCheckoutOf(work), () => saveMayEnd);

        const synced = service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'schedule_updated',
        });
        for (let tick = 0; tick < 20; tick += 1) {
            await Promise.resolve();
        }
        const pulledDuringSave = gitFacade.cloneOrPull.mock.calls.length;
        endSave();
        await save;
        await synced;

        expect(pulledDuringSave).toBe(0);
        expect(gitFacade.push).toHaveBeenCalledTimes(1);
    });

    it('pulls again and pushes again when the synced config push is rejected as non-fast-forward', async () => {
        const { service, gitFacade } = createService([
            { path: '.works/works.yml', status: 'modified' },
        ]);
        gitFacade.push
            .mockRejectedValueOnce(new Error(NOT_A_FAST_FORWARD))
            .mockResolvedValueOnce(undefined);

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(gitFacade.pull).toHaveBeenCalledTimes(2);
        expect(gitFacade.pull).toHaveBeenNthCalledWith(
            2,
            '/tmp/data-repo',
            { name: 'User One', email: 'user@example.com' },
            { userId: 'user-1', providerId: 'github', workId: 'dir-1' },
        );
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(gitFacade.push).toHaveBeenNthCalledWith(
            2,
            { dir: '/tmp/data-repo' },
            { userId: 'user-1', providerId: 'github', workId: 'dir-1' },
        );
        expect(gitFacade.pull.mock.invocationCallOrder[1]).toBeLessThan(
            gitFacade.push.mock.invocationCallOrder[1],
        );
    });

    it('keeps a commit somebody pushed between the pull and the push', async () => {
        const { service, gitFacade } = createService();
        // Marie saves an item right after this sync pulled.
        const remote = fakeDataRepository(gitFacade, ['item-edit']);

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(remote).toEqual(['generation', 'works.yml', 'item-edit']);
    });

    it('leaves the remote alone and reports when the push is still refused', async () => {
        const { service, gitFacade, eventEmitter } = createService([
            { path: '.works/works.yml', status: 'modified' },
        ]);
        gitFacade.push.mockRejectedValue(new Error(NOT_A_FAST_FORWARD));

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(gitFacade.push).toHaveBeenCalledTimes(3);
        for (const [pushOptions] of gitFacade.push.mock.calls) {
            expect(pushOptions).toEqual({ dir: '/tmp/data-repo' });
        }
        expect(eventEmitter.emit).toHaveBeenCalledWith(
            WorksConfigSyncFailedEvent.EVENT_NAME,
            expect.objectContaining({ errorMessage: NOT_A_FAST_FORWARD }),
        );
    });

    it('sends the commit of a refused sync with the next sync', async () => {
        const { service, gitFacade, eventEmitter } = createService();
        const remote = fakeDataRepository(gitFacade, ['edit-1', 'edit-2', 'edit-3']);
        const sync = () =>
            service.syncWork({ workId: 'dir-1', userId: 'user-1', reason: 'provider_changed' });

        await sync();
        expect(remote).not.toContain('works.yml');
        await sync();

        expect(remote).toEqual(['generation', 'works.yml', 'edit-1', 'edit-2', 'edit-3']);
        expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
    });

    it('skips the sync without a failure event while the data repo does not exist yet', async () => {
        const { service, gitFacade, writer, eventEmitter } = createService();
        gitFacade.repositoryExists.mockResolvedValue(false);

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(gitFacade.repositoryExists).toHaveBeenCalledWith(
            'ever-works',
            'compare-cloud-pricing-data',
            { userId: 'user-1', providerId: 'github', workId: 'dir-1' },
        );
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        expect(writer.writeToDataRepository).not.toHaveBeenCalled();
        expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('emits a failure event when the data repo of a generated Work is missing', async () => {
        const { service, gitFacade, eventEmitter } = createService([], {
            generationFinishedAt: new Date('2026-12-01T10:00:00Z'),
        });
        gitFacade.cloneOrPull.mockRejectedValue(new Error('HTTP Error: 404 Not Found'));

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(gitFacade.repositoryExists).not.toHaveBeenCalled();
        expect(eventEmitter.emit).toHaveBeenCalledWith(
            WorksConfigSyncFailedEvent.EVENT_NAME,
            expect.objectContaining({ errorMessage: expect.stringContaining('404 Not Found') }),
        );
    });

    it('emits a failure event when the data repo existence check fails', async () => {
        const { service, gitFacade, eventEmitter } = createService();
        gitFacade.repositoryExists.mockRejectedValue(new Error('rate limit exceeded'));

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        expect(eventEmitter.emit).toHaveBeenCalledWith(
            WorksConfigSyncFailedEvent.EVENT_NAME,
            expect.objectContaining({ errorMessage: 'rate limit exceeded' }),
        );
    });

    it('emits a failure event when the non-blocking sync fails', async () => {
        const { service, gitFacade, eventEmitter } = createService([
            { path: '.works/works.yml', status: 'modified' },
        ]);
        gitFacade.push.mockRejectedValue(new Error('permission denied'));

        await service.syncWork({
            workId: 'dir-1',
            userId: 'user-1',
            reason: 'provider_changed',
        });

        expect(eventEmitter.emit).toHaveBeenCalledWith(
            WorksConfigSyncFailedEvent.EVENT_NAME,
            expect.objectContaining({
                workId: 'dir-1',
                userId: 'user-1',
                reason: 'provider_changed',
                repository: 'ever-works/compare-cloud-pricing-data',
                errorMessage: 'permission denied',
            }),
        );
    });
});
