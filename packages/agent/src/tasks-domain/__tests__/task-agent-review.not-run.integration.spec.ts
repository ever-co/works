import { DataSource } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { TaskAgentReviewRepository } from '../../database/repositories/task-agent-review.repository';
import { TaskApproverRepository } from '../../database/repositories/task-side.repositories';
import { TaskRepository } from '../../database/repositories/task.repository';
import { TaskAgentReview } from '../../entities/task-agent-review.entity';
import { TaskApprover } from '../../entities/task-approver.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { AgentReviewNotRunNotice } from '../agent-review-not-run.notice';
import { TaskAgentReviewService } from '../task-agent-review.service';
import { TaskNotificationService } from '../task-notification.service';
import { TaskTransitionService } from '../task-transition.service';
import { TasksService } from '../tasks.service';
import { httpRefusalOf } from './http-refusal';

const GRETA = '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c10';
const CRITIC = '7b1e0f7a-5d0c-4c5a-8f2e-3a9d6c4b2e11';
const WRITER = 'c3f0b1d2-8e7a-4b6c-9d5e-1f2a3b4c5d60';
const WORK = '8c7d6e5f-4a3b-4c2d-9e1f-0a9b8c7d6e50';
const FIRST_COMMIT = 'a'.repeat(40);
const SECOND_COMMIT = 'b'.repeat(40);

const DIFF = {
    files: [
        { path: 'a.ts', status: 'modified', additions: 1, deletions: 1, patch: '@@\n-a\n+b\n' },
    ],
    truncated: false,
    totalFiles: 1,
    totalAdditions: 1,
    totalDeletions: 1,
    patchBytes: 12,
};

/** A picture has no text a reviewer could read. */
const PICTURE_DIFF = {
    ...DIFF,
    files: [{ path: 'hero.png', status: 'added', additions: 0, deletions: 0 }],
};

type RunRow = { id: string; status: string; errorMessage: string | null };

/** Greta owns the Task and asked the Agent Critic to approve it. */
describe('a review by an Agent that did not run', () => {
    let dataSource: DataSource;
    let task: Task;
    let tasks: TasksService;
    let transitions: TaskTransitionService;
    let reviews: TaskAgentReviewRepository;
    let notice: AgentReviewNotRunNotice;
    let approvers: TaskApproverRepository;
    let liveCommit: string;
    let diff: typeof DIFF | typeof PICTURE_DIFF;
    let isPullRequestReadable: boolean;
    let agentIds: string[];
    let runs: Map<string, RunRow>;
    const enqueue = jest.fn();
    const create = jest.fn();
    const savedMaxRuns = process.env.TASK_AGENT_REVIEW_MAX_RUNS;

    // By slot: two reviews of the same second have no order of their own in this database.
    const ledger = async () => {
        const rows = await reviews.listForTask(task.id);
        return rows.sort((a, b) => Number(a.slot) - Number(b.slot));
    };
    const critic = async () => (await tasks.listPeople(GRETA, task.id)).approvers[0];
    const changeTask = (change: Partial<Task>) =>
        dataSource.getRepository(Task).update(task.id, change);
    const currentTask = () => dataSource.getRepository(Task).findOneByOrFail({ id: task.id });
    const askAgain = (reviewId: string) => tasks.retryAgentReview(GRETA, task.id, reviewId);
    const endRun = async (status: string, errorMessage: string | null = null) => {
        const run = [...runs.values()].at(-1)!;
        Object.assign(run, { status, errorMessage });
        await notice.handleRunTerminal({
            runId: run.id,
            agentId: CRITIC,
            status,
            finishedAt: new Date(),
            attentionReason: null,
            queuedReason: null,
        });
    };

    const runTable = {
        createQueued: async () => {
            const number = String(runs.size + 1).padStart(12, '0');
            const run = {
                id: `00000000-0000-4000-8000-${number}`,
                status: 'queued',
                errorMessage: null,
            };
            runs.set(run.id, run);
            return run;
        },
        findById: async (id: string) => runs.get(id) ?? null,
        findByIds: async (ids: string[]) => ids.flatMap((id) => runs.get(id) ?? []),
        findAuthorAgentIdsForTask: async () => [WRITER],
        seedResumeContext: async () => undefined,
        setTriggerRunId: async () => undefined,
        markDispatchFailed: async (id: string, reason: string) => {
            Object.assign(runs.get(id)!, { status: 'failed', errorMessage: reason });
        },
    };
    const agentTable = {
        findById: async (id: string) => ({ id, userId: GRETA, slug: id, name: 'Critic' }),
        findByIdAndUser: async (id: string) => ({ id, userId: GRETA }),
        findManyByIdsForUser: async () => agentIds.map((id) => ({ id })),
    };
    const git = {
        getPullRequestStatus: async () => {
            if (!isPullRequestReadable) throw new Error('the provider is down');
            return {
                number: 42,
                state: 'open',
                merged: false,
                headSha: liveCommit,
                baseRef: 'main',
                ciState: 'passing',
                checks: [],
                checksComplete: true,
            };
        },
        getCompareDiff: async () => diff,
    };
    const works = {
        findById: async () => ({
            id: WORK,
            gitProvider: 'github',
            getRepoOwner: () => 'acme',
            getDataRepo: () => 'prices',
        }),
    };

    beforeEach(async () => {
        delete process.env.TASK_AGENT_REVIEW_MAX_RUNS;
        jest.clearAllMocks();
        enqueue.mockReset().mockResolvedValue({ runId: 'job' });
        create.mockReset().mockResolvedValue({ id: 'notice' });
        liveCommit = FIRST_COMMIT;
        diff = DIFF;
        isPullRequestReadable = true;
        agentIds = [CRITIC];
        runs = new Map();
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        const rows = new TaskRepository(dataSource.getRepository(Task));
        approvers = new TaskApproverRepository(dataSource.getRepository(TaskApprover));
        reviews = new TaskAgentReviewRepository(dataSource.getRepository(TaskAgentReview));
        task = await dataSource.getRepository(Task).save({
            userId: GRETA,
            slug: 'T-1',
            title: 'Price list',
            status: TaskStatus.IN_REVIEW,
            workId: WORK,
            prNumber: 42,
            prHeadSha: FIRST_COMMIT,
            createdByType: 'user',
            createdById: GRETA,
        } as Task);
        await approvers.add(task.id, 'agent', CRITIC);

        const notifications = new TaskNotificationService(
            { findByTaskId: async () => [] } as never,
            { create } as never,
        );
        notice = new AgentReviewNotRunNotice(
            reviews,
            rows,
            notifications,
            runTable as never,
            agentTable as never,
        );
        const assignees = { findAgentAssignees: async () => [], findByTaskId: async () => [] };
        const service = new TaskAgentReviewService(
            rows,
            reviews,
            approvers,
            works as never,
            assignees as never,
            runTable as never,
            agentTable as never,
            git as never,
            notice,
        );
        const moving: unknown[] = [];
        moving[0] = rows;
        moving[1] = { findByTaskId: async () => [] };
        moving[2] = approvers;
        moving[3] = assignees;
        moving[4] = runTable;
        moving[5] = { enqueue };
        moving[11] = agentTable;
        moving[12] = service;
        transitions = new TaskTransitionService(
            ...(moving as ConstructorParameters<typeof TaskTransitionService>),
        );
        const dependencies: unknown[] = [];
        dependencies[0] = rows;
        dependencies[1] = assignees;
        dependencies[2] = { findByTaskId: async () => [] };
        dependencies[3] = approvers;
        dependencies[7] = transitions;
        dependencies[10] = agentTable;
        dependencies[29] = service;
        tasks = new TasksService(...(dependencies as ConstructorParameters<typeof TasksService>));
    });

    afterEach(async () => {
        if (savedMaxRuns === undefined) delete process.env.TASK_AGENT_REVIEW_MAX_RUNS;
        else process.env.TASK_AGENT_REVIEW_MAX_RUNS = savedMaxRuns;
        await dataSource.destroy();
    });

    it('tells the owner once, and says in the panel why it did not start', async () => {
        enqueue.mockRejectedValue(new Error('the queue is full'));

        await transitions.requestAgentReviews(task);
        await endRun('failed', 'dispatch-failed: the queue is full');

        const keys = create.mock.calls.map(([sent]) => sent.deduplicationKey);
        expect(new Set(keys).size).toBe(1);
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: GRETA,
                title: 'T-1 was not reviewed',
                message:
                    'The review of "Price list" by Critic did not run: it could not be started. Open the Task to ask again or to choose somebody else.',
            }),
        );
        expect((await critic()).lastReview).toMatchObject({
            status: 'not-run',
            reason: 'not-started',
            askAgain: 'yes',
        });
    });

    it('starts one new review of the same commit when the owner asks again', async () => {
        await transitions.requestAgentReviews(task);
        expect((await critic()).lastReview).toMatchObject({ status: 'running', askAgain: 'no' });
        await endRun('completed');
        const [first] = await ledger();
        expect((await critic()).lastReview).toMatchObject({ reason: 'no-answer' });

        const [asked] = await Promise.all([askAgain(first.id), askAgain(first.id)]);

        expect(asked).toMatchObject({ actorId: CRITIC, lastReview: { status: 'running' } });
        const all = await ledger();
        expect(all).toHaveLength(2);
        expect(new Set(all.map((review) => review.headSha))).toEqual(new Set([FIRST_COMMIT]));
        expect(enqueue).toHaveBeenCalledTimes(2);
        const jobs = enqueue.mock.calls.map(([job]) => job.dedupKey);
        expect(new Set(jobs).size).toBe(2);
        // The platform itself still starts one review per commit.
        await transitions.requestAgentReviews(task);
        expect(await ledger()).toHaveLength(2);
    });

    it('asks about the commit the pull request is on now', async () => {
        await transitions.requestAgentReviews(task);
        await endRun('failed', 'the model did not answer');
        const [first] = await ledger();
        liveCommit = SECOND_COMMIT;

        await askAgain(first.id);

        const [, second] = await ledger();
        expect(second).toMatchObject({ headSha: SECOND_COMMIT, state: 'dispatched' });
    });

    it('says when the Task has used all its automatic reviews', async () => {
        process.env.TASK_AGENT_REVIEW_MAX_RUNS = '1';
        await transitions.requestAgentReviews(task);
        await endRun('failed', 'the model did not answer');
        const [first] = await ledger();

        expect((await critic()).lastReview).toMatchObject({
            reason: 'run-failed',
            askAgain: 'limit',
        });
        const refused = await httpRefusalOf(askAgain(first.id));
        expect(refused.getResponse()).toMatchObject({ code: 'TASK_REVIEW_LIMIT_REACHED' });
        expect(await ledger()).toHaveLength(1);
    });

    it('offers no new review by an Agent that no longer exists, and none to somebody else', async () => {
        await transitions.requestAgentReviews(task);
        await endRun('failed', 'the model did not answer');
        const [first] = await ledger();
        agentIds = [];

        expect((await critic()).lastReview).toMatchObject({ reason: 'agent-gone', askAgain: 'no' });
        const stranger = '11111111-2222-4333-8444-555555555555';
        const refused = await httpRefusalOf(tasks.retryAgentReview(stranger, task.id, first.id));
        expect(refused.getStatus()).toBe(404);
    });

    it('sends no notice about a run somebody stopped', async () => {
        await transitions.requestAgentReviews(task);
        await endRun('cancelled');

        expect(create).not.toHaveBeenCalled();
        expect((await critic()).lastReview).toMatchObject({ reason: 'stopped', askAgain: 'yes' });
    });

    describe('because none was started', () => {
        it('says what rules it out, tells the owner once, and forgets it with the next commit', async () => {
            diff = PICTURE_DIFF;

            await transitions.requestAgentReviews(task);
            await transitions.requestAgentReviews(task);

            const entry = await critic();
            expect(entry.lastReview).toEqual({
                id: entry.id,
                status: 'not-run',
                reason: 'unreadable-file',
                at: null,
                askAgain: 'no',
            });
            const keys = create.mock.calls.map(([sent]) => sent.deduplicationKey as string);
            expect(new Set(keys).size).toBe(1);
            expect(create).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: GRETA,
                    message:
                        'The review of "Price list" by Critic did not run: a changed file has no readable text, for example a picture. Open the Task to choose somebody else.',
                }),
            );

            await changeTask({ prHeadSha: SECOND_COMMIT });
            expect((await critic()).lastReview).toBeNull();
        });

        it('waits while a new attempt is planned, and lets the owner ask again after the last one', async () => {
            isPullRequestReadable = false;
            await transitions.requestAgentReviews(task);
            expect((await critic()).lastReview).toBeNull();
            expect(create).not.toHaveBeenCalled();

            await changeTask({ agentReviewPlanState: 'exhausted' });
            const { lastReview } = await critic();
            expect(lastReview).toMatchObject({ reason: 'not-readable', askAgain: 'yes' });

            isPullRequestReadable = true;
            const asked = await askAgain(lastReview!.id);
            expect(asked.lastReview).toMatchObject({ status: 'running' });
            expect(await ledger()).toHaveLength(1);
        });

        it('gives each Agent its own reason', async () => {
            agentIds = [CRITIC, WRITER];
            await approvers.add(task.id, 'agent', WRITER);
            diff = PICTURE_DIFF;

            await transitions.requestAgentReviews(task);

            const people = await tasks.listPeople(GRETA, task.id);
            const reasons = people.approvers.map((row) => [row.actorId, row.lastReview?.reason]);
            expect(new Map(reasons as [string, string][])).toEqual(
                new Map([
                    [CRITIC, 'unreadable-file'],
                    [WRITER, 'own-work'],
                ]),
            );
        });

        it('says that there is no pull request, only while the Task is in review', async () => {
            await changeTask({ prNumber: null, prHeadSha: null });
            expect((await critic()).lastReview).toMatchObject({
                reason: 'no-pull-request',
                askAgain: 'no',
            });

            await changeTask({ status: TaskStatus.IN_PROGRESS });
            expect((await critic()).lastReview).toBeNull();
        });

        it('says it when the reviews ran out before the newest commit', async () => {
            process.env.TASK_AGENT_REVIEW_MAX_RUNS = '1';
            await transitions.requestAgentReviews(task);
            const [first] = await ledger();
            await reviews.recordVerdict({
                reviewId: first.id,
                state: 'changes-requested',
                approver: {
                    id: first.approverId,
                    taskId: task.id,
                    reviewerAgentId: CRITIC,
                    approvalState: 'rejected',
                    decidedByRunId: first.runId,
                    decidedHeadSha: FIRST_COMMIT,
                },
            });
            expect((await critic()).lastReview).toMatchObject({ status: 'answered' });
            expect(create).not.toHaveBeenCalled();

            liveCommit = SECOND_COMMIT;
            await changeTask({ prHeadSha: SECOND_COMMIT });
            await transitions.requestAgentReviews(await currentTask());

            const { state, lastReview } = await critic();
            expect(state).toBe('rejected');
            expect(lastReview).toMatchObject({
                status: 'not-run',
                reason: 'reviews-used-up',
                at: null,
                askAgain: 'no',
            });
            expect(create).toHaveBeenCalledTimes(1);
        });
    });
});
