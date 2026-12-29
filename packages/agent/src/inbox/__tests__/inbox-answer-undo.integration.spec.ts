import { DataSource, Repository } from 'typeorm';
import type { InboxItemDto } from '@ever-works/contracts';
import { ENTITIES } from '@src/database/_entities-inventory';
import { AgentActionProposal } from '@src/entities/agent-action-proposal.entity';
import { AgentEscalation } from '@src/entities/agent-escalation.entity';
import { AgentRun } from '@src/entities/agent-run.entity';
import { InboxItem } from '@src/entities/inbox-item.entity';
import { TaskReviewRejection } from '@src/entities/task-review-rejection.entity';
import { AgentEscalationRepository } from '@src/database/repositories/agent-escalation.repository';
import { AgentRunRepository } from '@src/database/repositories/agent-run.repository';
import { InboxItemRepository } from '@src/database/repositories/inbox-item.repository';
import { TaskReviewRejectionRepository } from '@src/database/repositories/task-review-rejection.repository';
import { AgentApprovalsService } from '@src/agent-approvals/agent-approvals.service';
import { AgentEscalationService } from '@src/agents/agent-escalation.service';
import { RunSteeringService } from '@src/agents/run-steering.service';
import { InboxAnswerUndoService } from '../inbox-answer-undo.service';
import { InboxService } from '../inbox.service';

/**
 * Taking back an answer. The whole of it rests on compare-and-set writes (the
 * run that has not begun, the answer that was read), so the real services run
 * here against the real repositories on an in-memory better-sqlite3 database.
 */
describe('InboxAnswerUndoService (better-sqlite3)', () => {
    const OWNER = '11111111-1111-4111-8111-111111111111';
    const STRANGER = '99999999-9999-4999-8999-999999999999';
    const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const TASK = '77777777-7777-4777-8777-777777777777';
    const QUESTION = 'Which plan should new shops start on?';

    let dataSource: DataSource;
    let runRows: Repository<AgentRun>;
    let itemRows: Repository<InboxItem>;
    let escalationRows: Repository<AgentEscalation>;
    let proposalRows: Repository<AgentActionProposal>;
    let findingRows: Repository<TaskReviewRejection>;
    let runs: AgentRunRepository;
    let inbox: InboxService;
    let undoAnswers: InboxAnswerUndoService;
    let remoteCancel: jest.Mock;
    let thread: { answerWithdrawn: jest.Mock };
    let log: jest.Mock;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        runRows = dataSource.getRepository(AgentRun);
        itemRows = dataSource.getRepository(InboxItem);
        escalationRows = dataSource.getRepository(AgentEscalation);
        proposalRows = dataSource.getRepository(AgentActionProposal);
        findingRows = dataSource.getRepository(TaskReviewRejection);
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await Promise.all(
            [runRows, itemRows, escalationRows, proposalRows, findingRows].map((rows) =>
                rows.clear(),
            ),
        );
        const items = new InboxItemRepository(itemRows);
        runs = new AgentRunRepository(runRows);
        remoteCancel = jest.fn(async () => 'cancelled');
        thread = { answerWithdrawn: jest.fn(async () => undefined) };
        log = jest.fn(async () => undefined);
        const dispatcher = {
            enqueue: jest.fn(async ({ runId }: { runId: string }) => ({ runId: `job-${runId}` })),
        };
        const steering = new RunSteeringService(
            runs,
            undefined,
            dispatcher as never,
            undefined,
            undefined,
            new TaskReviewRejectionRepository(findingRows),
            { get: () => ({ cancel: remoteCancel }) } as never,
        );
        const approvals = new AgentApprovalsService(proposalRows, undefined as never);
        const escalations = new AgentEscalationService(
            new AgentEscalationRepository(escalationRows),
        );
        inbox = new InboxService(items, runs, steering, approvals, escalations);
        undoAnswers = new InboxAnswerUndoService(
            items,
            runs,
            steering,
            approvals,
            escalations,
            undefined,
            thread,
            { log } as never,
        );
    });

    function saveRun(overrides: Partial<AgentRun> = {}): Promise<AgentRun> {
        return runRows.save(
            runRows.create({
                userId: OWNER,
                agentId: AGENT,
                taskId: TASK,
                triggerKind: 'task',
                status: 'completed',
                gateAttempts: 0,
                persistent: false,
                awaitingInput: true,
                interruptRequested: false,
                startedAt: new Date(),
                ...overrides,
            } as Partial<AgentRun>),
        );
    }

    function saveItem(overrides: Partial<InboxItem>): Promise<InboxItem> {
        return itemRows.save(
            itemRows.create({
                userId: OWNER,
                kind: 'question',
                title: QUESTION,
                body: QUESTION,
                sourceType: 'agent-run',
                agentId: AGENT,
                taskId: TASK,
                ...overrides,
            } as Partial<InboxItem>),
        );
    }

    async function askedQuestion(): Promise<{ asking: AgentRun; item: InboxItem }> {
        const asking = await saveRun();
        const item = await saveItem({ agentRunId: asking.id });
        return { asking, item };
    }

    async function restartedRun(asking: AgentRun): Promise<AgentRun> {
        const all = await runRows.find({ order: { createdAt: 'ASC' } });
        const restarted = all.filter((run) => run.id !== asking.id);
        return restarted[restarted.length - 1];
    }

    const reloadItem = (item: InboxItem) => itemRows.findOneByOrFail({ id: item.id });
    const reloadRun = (run: AgentRun) => runRows.findOneByOrFail({ id: run.id });

    function refusedFor(reason: string) {
        return expect.objectContaining({ response: expect.objectContaining({ reason }) });
    }

    it('opens the question again, stops the run that had not begun and keeps the answer', async () => {
        const { asking, item } = await askedQuestion();
        const answered = await inbox.reply(OWNER, item.id, { text: 'The free plan' });
        expect(answered.item.undo).toMatchObject({ allowed: true, reason: null });
        const restarted = await restartedRun(asking);

        const outcome = await undoAnswers.undo(OWNER, item.id);

        expect(outcome).toMatchObject({ runCancelled: true, alreadyOpen: false });
        const after = await reloadItem(item);
        expect(after).toMatchObject({ status: 'open', answerText: null, answeredAt: null });
        expect(after.withdrawnAnswers).toEqual([
            {
                text: 'The free plan',
                optionId: null,
                answeredAt: expect.any(String),
                withdrawnAt: expect.any(String),
                withdrawnByUserId: OWNER,
            },
        ]);
        expect(await reloadRun(restarted)).toMatchObject({
            status: 'cancelled',
            startedAt: null,
            // The planner replays the answers of earlier runs from here.
            pendingInput: null,
        });
        expect(remoteCancel).toHaveBeenCalledWith(`job-${restarted.id}`);
        expect((await reloadRun(asking)).awaitingInput).toBe(true);
        expect(thread.answerWithdrawn).toHaveBeenCalledWith({
            userId: OWNER,
            taskId: TASK,
            question: QUESTION,
        });
    });

    it('writes one line into the activity, without the answer', async () => {
        const { item } = await askedQuestion();
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });

        await undoAnswers.undo(OWNER, item.id);
        await undoAnswers.undo(OWNER, item.id);

        expect(log).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: OWNER,
                actionType: 'inbox_answer_withdrawn',
                details: expect.objectContaining({ inboxItemId: item.id }),
            }),
        );
        expect(JSON.stringify(log.mock.calls)).not.toContain('The free plan');
    });

    it('starts a run for the second answer too, from the Inbox and from the Task chat', async () => {
        const { asking, item } = await askedQuestion();
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });
        await undoAnswers.undo(OWNER, item.id);

        const second = await inbox.answerParkedTaskQuestion({
            taskId: TASK,
            userId: OWNER,
            text: 'The paid plan',
        });

        expect(second).toMatchObject({ answered: true, delivered: true });
        const restarted = await restartedRun(asking);
        expect(restarted).toMatchObject({ status: 'queued', pendingInput: ['The paid plan'] });
        expect((await reloadItem(item)).answerText).toBe('The paid plan');
    });

    it('gives the reviewer findings the stopped run was given back to the next one', async () => {
        const { item } = await askedQuestion();
        const finding = await findingRows.save(
            findingRows.create({ taskId: TASK, source: 'task-review', feedback: 'No test yet' }),
        );
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });

        await undoAnswers.undo(OWNER, item.id);

        const after = await findingRows.findOneByOrFail({ id: finding.id });
        expect(after).toMatchObject({ consumedByRunId: null, consumedAt: null });
    });

    it('refuses once the run has begun, and leaves the run and the answer alone', async () => {
        const { asking, item } = await askedQuestion();
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });
        const restarted = await restartedRun(asking);
        await runs.markStarted(restarted.id, null);

        await expect(undoAnswers.undo(OWNER, item.id)).rejects.toEqual(refusedFor('acted'));

        expect((await reloadRun(restarted)).status).toBe('running');
        expect(await reloadItem(item)).toMatchObject({
            status: 'answered',
            answerText: 'The free plan',
        });
        const shown = (await inbox.getForUser(item.id, OWNER)) as InboxItemDto;
        expect(shown.undo).toMatchObject({ allowed: false, reason: 'acted', runId: restarted.id });
        expect(thread.answerWithdrawn).not.toHaveBeenCalled();
    });

    it('refuses after ten minutes', async () => {
        const { asking, item } = await askedQuestion();
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });
        const restarted = await restartedRun(asking);
        await itemRows.update(item.id, { answeredAt: new Date(Date.now() - 10 * 60_000) });

        await expect(undoAnswers.undo(OWNER, item.id)).rejects.toEqual(refusedFor('window'));

        expect((await reloadRun(restarted)).status).toBe('queued');
        expect((await reloadItem(item)).status).toBe('answered');
    });

    it('answers a stranger as if the decision did not exist', async () => {
        const { asking, item } = await askedQuestion();
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });

        await expect(undoAnswers.undo(STRANGER, item.id)).rejects.toMatchObject({ status: 404 });

        expect((await reloadRun(await restartedRun(asking))).status).toBe('queued');
        expect((await reloadItem(item)).status).toBe('answered');
    });

    it('withdraws once when two clicks arrive together', async () => {
        const { item } = await askedQuestion();
        await inbox.reply(OWNER, item.id, { text: 'The free plan' });

        const outcomes = await Promise.all([
            undoAnswers.undo(OWNER, item.id),
            undoAnswers.undo(OWNER, item.id),
        ]);

        expect(outcomes.map((outcome) => outcome.alreadyOpen).sort()).toEqual([false, true]);
        expect((await reloadItem(item)).withdrawnAnswers).toHaveLength(1);
        expect(thread.answerWithdrawn).toHaveBeenCalledTimes(1);
    });

    it('never offers undo for an answer a live run already read', async () => {
        const live = await saveRun({ status: 'running' });
        const item = await saveItem({ agentRunId: live.id });

        const answered = await inbox.reply(OWNER, item.id, { text: 'The free plan' });

        expect(answered.item.undo).toMatchObject({ allowed: false, reason: 'acted' });
        await expect(undoAnswers.undo(OWNER, item.id)).rejects.toEqual(refusedFor('acted'));
    });

    describe('approvals', () => {
        async function pendingApproval(overrides: Partial<AgentActionProposal>) {
            const proposal = await proposalRows.save(
                proposalRows.create({
                    userId: OWNER,
                    agentId: AGENT,
                    actionType: 'other',
                    title: 'Rename the blog',
                    payload: {},
                    riskFlags: [],
                    status: 'pending',
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    ...overrides,
                } as Partial<AgentActionProposal>),
            );
            const item = await saveItem({
                kind: 'approval',
                sourceType: 'proposal',
                proposalId: proposal.id,
                options: [
                    { id: 'approve', label: 'Approve' },
                    { id: 'reject', label: 'Reject' },
                ],
            });
            return { proposal, item };
        }

        it('waits for a decision again', async () => {
            const { proposal, item } = await pendingApproval({});
            await inbox.reply(OWNER, item.id, { optionId: 'approve' });

            await undoAnswers.undo(OWNER, item.id);

            const after = await proposalRows.findOneByOrFail({ id: proposal.id });
            expect(after).toMatchObject({ status: 'pending', decidedById: null, decidedVia: null });
            expect((await reloadItem(item)).status).toBe('open');
        });

        it('is final when the approval sets something off at once', async () => {
            const { proposal, item } = await pendingApproval({
                actionType: 'send_message',
                payload: { kind: 'email-draft' },
            });
            const answered = await inbox.reply(OWNER, item.id, { optionId: 'approve' });
            expect(answered.item.undo).toMatchObject({ allowed: false, reason: 'acted' });

            await expect(undoAnswers.undo(OWNER, item.id)).rejects.toEqual(refusedFor('acted'));

            const after = await proposalRows.findOneByOrFail({ id: proposal.id });
            expect(after.status).toBe('approved');
        });
    });

    describe('escalations', () => {
        async function openEscalation() {
            const escalation = await escalationRows.save(
                escalationRows.create({
                    userId: OWNER,
                    taskId: TASK,
                    reasonCode: 'manual',
                    summary: 'The checks stayed red',
                    decisionNeeded: 'Try once more?',
                    dedupKey: 'manual:1',
                } as unknown as Partial<AgentEscalation>),
            );
            const item = await saveItem({
                kind: 'escalation',
                sourceType: 'escalation',
                escalationId: escalation.id,
            });
            return { escalation, item };
        }

        it('is open again on its own record', async () => {
            const { escalation, item } = await openEscalation();
            await inbox.reply(OWNER, item.id, { text: 'Try once more' });

            await undoAnswers.undo(OWNER, item.id);

            const after = await escalationRows.findOneByOrFail({ id: escalation.id });
            expect(after).toMatchObject({
                status: 'open',
                resolutionNote: null,
                resolvedByUserId: null,
            });
        });

        it.each([
            ['only closed it', undefined, { allowed: true, reason: null }],
            ['opened a follow-up Task', { workStarted: true }, { allowed: false, reason: 'acted' }],
        ])('knows whether the Task page %s', async (_what, options, undo) => {
            const { escalation, item } = await openEscalation();
            const escalations = new AgentEscalationService(
                new AgentEscalationRepository(escalationRows),
                undefined,
                inbox,
            );
            const scope = { tenantId: null, organizationId: null };

            await escalations.resolveForTask(
                escalation.id,
                OWNER,
                TASK,
                scope,
                'Try once more',
                options,
            );

            const shown = (await inbox.getForUser(item.id, OWNER)) as InboxItemDto;
            expect(shown.undo).toMatchObject(undo);
        });

        it('puts the answer back when its record cannot be opened again', async () => {
            const { escalation, item } = await openEscalation();
            await inbox.reply(OWNER, item.id, { text: 'Try once more' });
            await escalationRows.update(escalation.id, { resolvedByUserId: STRANGER });

            await expect(undoAnswers.undo(OWNER, item.id)).rejects.toMatchObject({ status: 409 });

            const after = await reloadItem(item);
            expect(after).toMatchObject({ status: 'answered', answerText: 'Try once more' });
            expect(after.withdrawnAnswers ?? null).toBeNull();
            expect(thread.answerWithdrawn).not.toHaveBeenCalled();
        });
    });
});
