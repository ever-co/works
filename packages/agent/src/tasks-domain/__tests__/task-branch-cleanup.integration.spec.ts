import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource, type Repository } from 'typeorm';
import { DistributedTaskLockService } from '../../cache/distributed-task-lock.service';
import { ENTITIES } from '../../database/_entities-inventory';
import { TaskRepository } from '../../database/repositories/task.repository';
import { CacheEntry } from '../../entities/cache.entity';
import {
    Task,
    TaskPriority,
    TaskStatus,
    type TaskLinkedPullRequest,
} from '../../entities/task.entity';
import { TASK_BRANCH_SWEEP_LOCK_KEY, type TaskBranchSweepOptions } from '../task-branch-cleanup';
import { TaskWorkspaceService } from '../task-workspace.service';

/**
 * The nightly branch clean-up (`TaskWorkspaceService.sweepStaleBranches`) against real git
 * repositories and real better-sqlite3. Whether a branch holds commits the base lacks is git's own
 * answer here, a squash merge included. The provider stand-in answers "not found" with `null`, as
 * the GitHub plugin does. Skipped without the `git` binary.
 */

const hasGit = spawnSync('git', ['--version']).status === 0;

const OWNER = '11111111-1111-4111-8111-111111111111';
const WORK = '33333333-3333-4333-8333-333333333333';
const STALE_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const PRIMARY = 'acme/widgets';
const MOUNT = 'acme/site';
const BRANCH = 'task/t-1-add-prices';

type ServiceArgs = ConstructorParameters<typeof TaskWorkspaceService>;

const GIT_ENV = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Spec',
    GIT_AUTHOR_EMAIL: 'spec@example.invalid',
    GIT_COMMITTER_NAME: 'Spec',
    GIT_COMMITTER_EMAIL: 'spec@example.invalid',
};

/** One bare repository on the provider. Commits carry no files: only the history matters here. */
class RemoteRepository {
    private readonly path: string;
    private readonly tree: string;
    private commits = 0;

    constructor(root: string, name: string) {
        this.path = join(root, `${name}.git`);
        spawnSync('git', ['init', '--bare', '--initial-branch=main', this.path], { env: GIT_ENV });
        this.tree = this.git('mktree');
        this.commitTo('main');
    }

    private git(...args: string[]): string {
        const result = spawnSync('git', args, {
            cwd: this.path,
            encoding: 'utf8',
            env: GIT_ENV,
            input: '',
        });
        if (result.status !== 0) {
            throw new Error(`git ${args.join(' ')} exited ${result.status}: ${result.stderr}`);
        }
        return result.stdout.trim();
    }

    private commit(branch: string, message: string, ...parents: string[]): void {
        const parentArgs = parents.flatMap((parent) => ['-p', parent]);
        const sha = this.git('commit-tree', this.tree, ...parentArgs, '-m', message);
        this.git('update-ref', `refs/heads/${branch}`, sha);
    }

    commitTo(branch: string): void {
        this.commits += 1;
        const parent = this.head(`refs/heads/${branch}`);
        const parents = parent ? [parent] : [];
        this.commit(branch, `Change ${this.commits} on ${branch}`, ...parents);
    }

    branchFromMain(branch: string): void {
        this.git('update-ref', `refs/heads/${branch}`, 'refs/heads/main');
    }

    merge(branch: string): void {
        this.commit('main', `Merge ${branch}`, 'refs/heads/main', `refs/heads/${branch}`);
    }

    squashMerge(branch: string): void {
        this.commit('main', `Squash ${branch}`, 'refs/heads/main');
    }

    head(ref: string): string | null {
        const args = ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`];
        const result = spawnSync('git', args, { cwd: this.path, encoding: 'utf8' });
        return result.status === 0 ? result.stdout.trim() : null;
    }

    has(branch: string): boolean {
        return this.head(`refs/heads/${branch}`) !== null;
    }

    contains(ancestorSha: string, descendantSha: string): boolean {
        const args = ['merge-base', '--is-ancestor', ancestorSha, descendantSha];
        return spawnSync('git', args, { cwd: this.path }).status === 0;
    }

    deleteBranch(branch: string): void {
        if (!this.has(branch)) throw new Error('Reference does not exist');
        this.git('update-ref', '-d', `refs/heads/${branch}`);
    }
}

interface PullRequest {
    state: 'open' | 'closed' | 'merged';
    headSha: string;
}

/** The git facade's reads and its one delete, answered by the repositories above. */
class Provider {
    readonly repositories = new Map<string, RemoteRepository>();
    readonly pullRequests = new Map<string, PullRequest>();
    /** Set to make every call fail, as an outage or a rate limit does. */
    outage: Error | null = null;
    /** Set to make the provider refuse a delete. */
    deleteRefusal: Error | null = null;
    /** The connection cannot see any repository: GitHub answers "not found" to everything. */
    blind = false;
    /** How long every call takes, on the clock of `elapsedMs`. */
    msPerCall = 0;
    elapsedMs = 0;
    calls = 0;

    private repository(owner: string, repo: string): RemoteRepository | null {
        this.calls += 1;
        this.elapsedMs += this.msPerCall;
        if (this.outage) throw this.outage;
        if (this.blind) return null;
        return this.repositories.get(`${owner}/${repo}`) ?? null;
    }

    readonly facade = {
        getRepository: async (owner: string, repo: string) =>
            this.repository(owner, repo) ? { defaultBranch: 'main' } : null,
        getCommitShaForRef: async (owner: string, repo: string, ref: string) =>
            this.repository(owner, repo)?.head(`refs/${ref}`) ?? null,
        isAncestorCommit: async (
            owner: string,
            repo: string,
            ancestorSha: string,
            descendantSha: string,
        ) => this.repository(owner, repo)?.contains(ancestorSha, descendantSha) ?? null,
        getPullRequest: async (owner: string, repo: string, prNumber: number) =>
            this.repository(owner, repo)
                ? (this.pullRequests.get(`${owner}/${repo}#${prNumber}`) ?? null)
                : null,
        deleteBranch: async (owner: string, repo: string, branch: string) => {
            const repository = this.repository(owner, repo);
            if (!repository) throw new Error('Not Found');
            if (this.deleteRefusal) throw this.deleteRefusal;
            repository.deleteBranch(branch);
        },
    };
}

(hasGit ? describe : describe.skip)('the nightly branch clean-up on real repositories', () => {
    let root: string;
    let dataSource: DataSource;
    let taskRows: Repository<Task>;
    let tasks: TaskRepository;
    let provider: Provider;
    let primary: RemoteRepository;
    let taskBranchCleanup: 'on-merge' | 'manual';
    let sweepLock: DistributedTaskLockService;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        taskRows = dataSource.getRepository(Task);
        tasks = new TaskRepository(taskRows);
        sweepLock = new DistributedTaskLockService(dataSource.getRepository(CacheEntry));
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await taskRows.clear();
        root = mkdtempSync(join(tmpdir(), 'task-branch-cleanup-'));
        provider = new Provider();
        primary = new RemoteRepository(root, 'widgets');
        provider.repositories.set(PRIMARY, primary);
        primary.branchFromMain(BRANCH);
        taskBranchCleanup = 'on-merge';
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    /** The clean-up of the night `nightsLater` nights from now, one call of it. */
    const sweepCall = (nightsLater = 0, options: Partial<TaskBranchSweepOptions> = {}) => {
        const works = {
            findById: async (id: string) => ({
                id,
                gitProvider: 'github',
                taskBranchCleanup,
                taskIsolationBaseBranch: null,
                getRepoOwner: () => 'acme',
                getDataRepo: () => 'widgets',
            }),
        };
        const args: ServiceArgs = [
            works as unknown as ServiceArgs[0],
            tasks,
            {} as unknown as ServiceArgs[2],
            undefined,
            provider.facade as unknown as ServiceArgs[4],
        ];
        args[14] = sweepLock;
        const startedAt = new Date(Date.now() + nightsLater * DAY).toISOString();
        return new TaskWorkspaceService(...args).sweepStaleBranches({
            staleDays: STALE_DAYS,
            startedAt,
            ...options,
        });
    };

    const sweep = async (nightsLater = 0) => ({ cleaned: (await sweepCall(nightsLater)).cleaned });

    async function saveTask(over: Partial<Task> = {}, lastChanged = new Date()): Promise<Task> {
        const row = await taskRows.save(
            taskRows.create({
                userId: OWNER,
                slug: 'T-1',
                title: 'Add prices',
                status: TaskStatus.CANCELLED,
                priority: TaskPriority.P3,
                createdByType: 'user',
                createdById: OWNER,
                workId: WORK,
                branchRef: BRANCH,
                branchState: 'pushed',
                ...over,
            } as Partial<Task>),
        );
        await setLastChange(row, lastChanged);
        return row;
    }

    async function setLastChange(task: Task, lastChanged: Date): Promise<void> {
        // The update builder would set `updatedAt` to now unless the SET names it.
        await taskRows
            .createQueryBuilder()
            .update(Task)
            .set({ createdAt: lastChanged, updatedAt: lastChanged })
            .where('id = :id', { id: task.id })
            .execute();
    }

    const readTask = (task: Task) => taskRows.findOneByOrFail({ id: task.id });

    function openPullRequest(prNumber: number, state: PullRequest['state']): void {
        const headSha = primary.head(`refs/heads/${BRANCH}`) as string;
        provider.pullRequests.set(`${PRIMARY}#${prNumber}`, { state, headSha });
    }

    describe('a branch with commits found nowhere else', () => {
        it.each([
            ['cancelled, its pull request open', TaskStatus.CANCELLED, 'open' as const],
            ['done, its pull request closed without a merge', TaskStatus.DONE, 'closed' as const],
        ])('stays when the Task is %s', async (_label, status, state) => {
            primary.commitTo(BRANCH);
            openPullRequest(7, state);
            const task = await saveTask({ status, branchState: 'pr-open', prNumber: 7 });

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            expect(primary.has(BRANCH)).toBe(true);
            expect((await readTask(task)).branchState).toBe('pr-open');
        });

        it('stays when the Task is cancelled and never had a pull request', async () => {
            primary.commitTo(BRANCH);
            const task = await saveTask();

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            expect(primary.has(BRANCH)).toBe(true);
            expect((await readTask(task)).branchState).toBe('pushed');
        });

        it('stays when they were pushed after its pull request was merged', async () => {
            primary.commitTo(BRANCH);
            openPullRequest(7, 'merged');
            primary.squashMerge(BRANCH);
            primary.commitTo(BRANCH);
            await saveTask({ status: TaskStatus.DONE, branchState: 'pr-open', prNumber: 7 });

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            expect(primary.has(BRANCH)).toBe(true);
        });

        it('stays when nobody touched the Task for 14 days, and is looked at again a week later', async () => {
            const lastChanged = new Date(Date.now() - 30 * DAY);
            primary.commitTo(BRANCH);
            const task = await saveTask({ status: TaskStatus.IN_PROGRESS }, lastChanged);

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });
            expect(primary.has(BRANCH)).toBe(true);
            expect((await readTask(task)).updatedAt.getTime()).toBe(lastChanged.getTime());

            primary.merge(BRANCH);
            await expect(sweep(7)).resolves.toEqual({ cleaned: 1 });
            expect(primary.has(BRANCH)).toBe(false);
        });
    });

    describe('a branch with nothing left to lose', () => {
        const expectCleaned = async (task: Task) => {
            await expect(sweep()).resolves.toEqual({ cleaned: 1 });
            expect(primary.has(BRANCH)).toBe(false);
            expect((await readTask(task)).branchState).toBe('cleaned');
        };

        it('goes when its pull request was squash merged', async () => {
            primary.commitTo(BRANCH);
            openPullRequest(7, 'merged');
            primary.squashMerge(BRANCH);
            await expectCleaned(
                await saveTask({ status: TaskStatus.DONE, branchState: 'pr-open', prNumber: 7 }),
            );
        });

        it('goes when it was merged by hand, without a pull request', async () => {
            primary.commitTo(BRANCH);
            primary.merge(BRANCH);
            await expectCleaned(await saveTask({ status: TaskStatus.DONE }));
        });

        it('goes when nobody committed to it and the base moved on', async () => {
            primary.commitTo('main');
            await expectCleaned(await saveTask());
        });

        it('goes when nobody touched the Task for 14 days', async () => {
            const lastChanged = new Date(Date.now() - 30 * DAY);
            await expectCleaned(await saveTask({ status: TaskStatus.IN_PROGRESS }, lastChanged));
        });

        it('is recorded as cleaned when it is already gone', async () => {
            primary.deleteBranch(BRANCH);
            await expectCleaned(await saveTask());
        });
    });

    describe('the branch of a Task that already says "merged"', () => {
        const link: TaskLinkedPullRequest = {
            repositoryId: MOUNT,
            branch: BRANCH,
            baseRef: 'main',
            headSha: null,
            prNumber: 3,
            prUrl: 'https://github.com/acme/site/pull/3',
            state: 'pr-open',
            error: null,
            updatedAt: '2026-09-01T00:00:00.000Z',
        };

        beforeEach(() => {
            const mount = new RemoteRepository(root, 'site');
            provider.repositories.set(MOUNT, mount);
            primary.commitTo(BRANCH);
            openPullRequest(7, 'merged');
            primary.squashMerge(BRANCH);
        });

        const saveMergedTask = (over: Partial<Task> = {}, lastChanged?: Date) =>
            saveTask(
                {
                    status: TaskStatus.DONE,
                    branchState: 'merged',
                    prNumber: 7,
                    mergedBranchPendingSince: new Date(),
                    ...over,
                },
                lastChanged,
            );

        it('goes, and the Task still says "merged" and links its pull requests', async () => {
            const lastChanged = new Date(Date.now() - DAY);
            const task = await saveMergedTask({ linkedPullRequests: [link] }, lastChanged);

            await expect(sweep()).resolves.toEqual({ cleaned: 1 });

            expect(primary.has(BRANCH)).toBe(false);
            const after = await readTask(task);
            expect(after.branchState).toBe('merged');
            expect(after.linkedPullRequests).toEqual([link]);
            expect(after.updatedAt.getTime()).toBe(lastChanged.getTime());
            await expect(sweep()).resolves.toEqual({ cleaned: 0 });
        });

        it('stays when it was merged before the clean-up deleted merged branches', async () => {
            await saveMergedTask({ mergedBranchPendingSince: null });

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            expect(primary.has(BRANCH)).toBe(true);
        });

        it('stays while the Task is still being worked on', async () => {
            await saveMergedTask({ status: TaskStatus.IN_PROGRESS });

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            expect(primary.has(BRANCH)).toBe(true);
        });

        it('stays when commits were pushed after the merge', async () => {
            primary.commitTo(BRANCH);
            const task = await saveMergedTask({ linkedPullRequests: [link] });

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            expect(primary.has(BRANCH)).toBe(true);
            const { linkedPullRequests, mergedBranchPendingSince } = await taskRows.findOneOrFail({
                where: { id: task.id },
                select: { id: true, linkedPullRequests: true, mergedBranchPendingSince: true },
            });
            expect(linkedPullRequests).toEqual([link]);
            expect(mergedBranchPendingSince).toBeTruthy();
        });

        it('is tried again the next night when the provider refuses the delete', async () => {
            await saveMergedTask();
            provider.deleteRefusal = new Error('Resource not accessible by integration');
            await expect(sweep()).resolves.toEqual({ cleaned: 0 });

            provider.deleteRefusal = null;
            await expect(sweep(1)).resolves.toEqual({ cleaned: 1 });

            expect(primary.has(BRANCH)).toBe(false);
        });
    });

    describe('when the provider does not help', () => {
        it('keeps the branch through an outage and cleans it up the next night', async () => {
            const task = await saveTask();
            provider.outage = new Error('API rate limit exceeded');

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });
            expect((await readTask(task)).branchState).toBe('pushed');

            provider.outage = null;
            await expect(sweep(1)).resolves.toEqual({ cleaned: 1 });
            expect(primary.has(BRANCH)).toBe(false);
        });

        it('does not record a refused delete as cleaned, and tries again the next night', async () => {
            const task = await saveTask();
            provider.deleteRefusal = new Error('Resource not accessible by integration');

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });
            expect((await readTask(task)).branchState).toBe('pushed');

            provider.deleteRefusal = null;
            await expect(sweep(1)).resolves.toEqual({ cleaned: 1 });
            expect((await readTask(task)).branchState).toBe('cleaned');
        });

        it('does not take "not found" from a connection that cannot see the repository for a deleted branch', async () => {
            const task = await saveTask();
            provider.blind = true;

            await expect(sweep()).resolves.toEqual({ cleaned: 0 });
            expect((await readTask(task)).branchState).toBe('pushed');
        });
    });

    describe('the share of one night', () => {
        const keepBranch = () => primary.commitTo(BRANCH);
        const saveTasks = async (count: number) => {
            const longAgo = new Date(Date.now() - DAY);
            for (let index = 0; index < count; index += 1) {
                await saveTask({ slug: `T-${index}` }, longAgo);
            }
        };

        afterEach(() => jest.restoreAllMocks());

        it('ends a call before the worker stops waiting, and the next call goes on with the rest', async () => {
            const begin = Date.now();
            jest.spyOn(Date, 'now').mockImplementation(() => begin + provider.elapsedMs);
            provider.msPerCall = 2_000;
            keepBranch();
            await saveTasks(6);

            const first = await sweepCall();

            expect(first.isFinished).toBe(false);
            expect(provider.elapsedMs).toBeGreaterThan(25_000);
            expect(provider.elapsedMs).toBeLessThan(45_000);
            const { startedAt } = first;
            const second = await sweepCall(0, { startedAt });
            expect(second).toMatchObject({ looked: 6 - first.looked, isFinished: true });
            await expect(sweepCall(0, { startedAt })).resolves.toMatchObject({ looked: 0 });
        });

        it('looks at no more Tasks than it is asked to', async () => {
            keepBranch();
            await saveTasks(3);
            await expect(sweepCall(0, { limit: 2 })).resolves.toMatchObject({ looked: 2 });
        });

        it('leaves a kept branch alone for a week, unless its Task changes', async () => {
            keepBranch();
            const task = await saveTask({}, new Date(Date.now() - DAY));
            await expect(sweepCall()).resolves.toMatchObject({ looked: 1 });

            const callsOfOneLook = provider.calls;
            await expect(sweepCall(1)).resolves.toMatchObject({ looked: 0 });
            expect(provider.calls).toBe(callsOfOneLook);

            await setLastChange(task, new Date(Date.now() + 60_000));
            await expect(sweepCall(1)).resolves.toMatchObject({ looked: 1 });
        });

        it('stops at once when the provider limits requests, and goes on the next night', async () => {
            await saveTasks(3);
            provider.outage = Object.assign(new Error('API rate limit exceeded'), { status: 429 });

            await expect(sweepCall()).resolves.toMatchObject({ looked: 1, isFinished: true });
            expect(provider.calls).toBe(1);

            provider.outage = null;
            await expect(sweepCall(1)).resolves.toMatchObject({ cleaned: 3, looked: 3 });
        });

        it('is left to the run that is already at it', async () => {
            keepBranch();
            await saveTasks(1);

            const { result } = await sweepLock.runExclusive(TASK_BRANCH_SWEEP_LOCK_KEY, () =>
                sweepCall(),
            );

            expect(result).toMatchObject({ looked: 0, isFinished: true });
            expect(provider.calls).toBe(0);
            await expect(sweepCall()).resolves.toMatchObject({ looked: 1 });
        });
    });

    it('never touches the branches of a Work that deletes them by hand', async () => {
        taskBranchCleanup = 'manual';
        await saveTask();

        await expect(sweep()).resolves.toEqual({ cleaned: 0 });

        expect(primary.has(BRANCH)).toBe(true);
    });

    it('never deletes the base branch, whatever the Task names as its branch', async () => {
        await saveTask({ branchRef: 'main' });

        await expect(sweep()).resolves.toEqual({ cleaned: 0 });

        expect(primary.has('main')).toBe(true);
    });

    it('judges each repository of a Task on its own, and comes back for the one it kept', async () => {
        const mount = new RemoteRepository(root, 'site');
        provider.repositories.set(MOUNT, mount);
        mount.branchFromMain(BRANCH);
        mount.commitTo(BRANCH);
        const entry: TaskLinkedPullRequest = {
            repositoryId: MOUNT,
            branch: BRANCH,
            baseRef: 'main',
            headSha: null,
            prNumber: null,
            prUrl: null,
            state: 'pushed',
            error: null,
            updatedAt: '2026-09-01T00:00:00.000Z',
        };
        const task = await saveTask({ linkedPullRequests: [entry] });

        await expect(sweep()).resolves.toEqual({ cleaned: 0 });

        expect(primary.has(BRANCH)).toBe(false);
        expect(mount.has(BRANCH)).toBe(true);
        const afterFirstNight = await readTask(task);
        expect(afterFirstNight.branchState).toBe('pushed');
        expect(afterFirstNight.linkedPullRequests).toEqual([entry]);

        mount.merge(BRANCH);
        await expect(sweep(7)).resolves.toEqual({ cleaned: 1 });

        expect(mount.has(BRANCH)).toBe(false);
        const afterSecondNight = await readTask(task);
        expect(afterSecondNight.branchState).toBe('cleaned');
        expect(afterSecondNight.linkedPullRequests).toBeNull();
    });
});
