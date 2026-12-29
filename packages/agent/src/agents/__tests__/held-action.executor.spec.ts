import { AgentActionProposalDecidedEvent } from '../../agent-approvals/agent-action-proposal-decided.event';
import { ActivityActionType } from '../../entities/activity-log.types';
import {
    COMMIT,
    EMAIL,
    heldActionBench,
    NOW,
    pinToday,
} from '../../agent-approvals/__tests__/held-action.fixture';
import { HeldActionExecutor } from '../held-action.executor';

type Verdict = { decision: string; railId: string | null; reasonCode: string | null };

const ALLOW: Verdict = { decision: 'allow', railId: null, reasonCode: null };

function setup() {
    const bench = heldActionBench();
    const sendEmail = jest.fn(async (): Promise<Record<string, unknown>> => ({ messageId: 'm1' }));
    const commitToRepo = jest.fn(async (): Promise<Record<string, unknown>> => ({ sha: 'sha-9' }));
    const tools = [
        { name: 'sendEmail', invoke: sendEmail },
        { name: 'commitToRepo', invoke: commitToRepo },
    ];
    const toolService = { resolveGrantedTools: jest.fn(async () => ({ tools, refused: [] })) };
    const gate = { evaluate: jest.fn(async () => ALLOW) };
    const activityLog = { log: jest.fn(async () => undefined) };
    const thread = { approvedActionFinished: jest.fn(async () => undefined) };
    const agents = { findById: jest.fn(async () => bench.agent as typeof bench.agent | null) };
    const executor = new HeldActionExecutor(
        bench.service,
        agents as never,
        toolService as never,
        gate as never,
        activityLog as never,
        bench.inbox as never,
        thread as never,
    );
    const approve = async (args: unknown = EMAIL, tool = 'sendEmail') => {
        const held = await bench.hold(args, tool);
        const id = held?.decisionId ?? '';
        await bench.approvals.decide('u1', id, 'approved');
        return id;
    };
    return {
        ...bench,
        sendEmail,
        commitToRepo,
        tools,
        toolService,
        gate,
        activityLog,
        thread,
        agents,
        executor,
        approve,
    };
}

describe('HeldActionExecutor', () => {
    pinToday();

    it('sends an approved message once, with the content that was stopped', async () => {
        const { approve, executor, sendEmail, toolService, gate, table, activityLog, thread } =
            setup();
        const id = await approve();

        await Promise.all([executor.carryOut(id), executor.carryOut(id)]);
        await executor.carryOut(id);

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(sendEmail).toHaveBeenCalledWith(EMAIL);
        expect(toolService.resolveGrantedTools).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'a1' }),
            expect.objectContaining({ runId: 'r1', taskId: 't1', withoutToolServers: true }),
        );
        expect(gate.evaluate).toHaveBeenCalledWith(
            expect.objectContaining({ toolName: 'sendEmail', approvedByPerson: true }),
        );
        expect(table.rows[0]).toMatchObject({ executionState: 'executed', executionError: null });
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({
                actionType: ActivityActionType.SAFETY_HELD_ACTION_EXECUTED,
                actorAgentId: 'a1',
            }),
        );
        expect(thread.approvedActionFinished).toHaveBeenCalledWith(
            expect.objectContaining({ taskId: 't1', done: true }),
        );
    });

    it('starts when the decision is made, and only for an approval', async () => {
        const { hold, approvals, events, executor, sendEmail, table } = setup();
        events.on(AgentActionProposalDecidedEvent.EVENT_NAME, (event) =>
            executor.handleProposalDecided(event),
        );
        const first = await hold();
        await approvals.decide('u1', first?.decisionId ?? '', 'rejected');
        const second = await hold();
        await approvals.decide('u1', second?.decisionId ?? '', 'approved');
        await new Promise((resolve) => setImmediate(resolve));

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(table.rows.map((row) => row.executionState)).toEqual(['discarded', 'executed']);
    });

    it('does nothing with content that was changed after it was stopped', async () => {
        const { approve, executor, sendEmail, table, inbox } = setup();
        const id = await approve();
        const [row] = table.rows;
        row.payload = { ...row.payload, args: { ...EMAIL, to: ['mallory@example.com'] } };

        await executor.carryOut(id);

        expect(sendEmail).not.toHaveBeenCalled();
        expect(row).toMatchObject({ executionState: 'failed', executionError: 'contentChanged' });
        expect(inbox.notice).toHaveBeenCalledWith(
            'u1',
            expect.objectContaining({ title: 'An approved action was not done' }),
        );
    });

    it.each([
        [
            'switched off',
            { decision: 'refused', railId: 'ladder', reasonCode: 'rung-off' },
            'switchedOff',
        ],
        ['paused', { decision: 'refused', railId: 'workspace-pause', reasonCode: null }, 'paused'],
    ])('does nothing while the work is %s', async (_name, verdict, problem) => {
        const { approve, executor, sendEmail, gate, table } = setup();
        const id = await approve();
        gate.evaluate.mockResolvedValue(verdict);

        await executor.carryOut(id);

        expect(sendEmail).not.toHaveBeenCalled();
        expect(table.rows[0].executionError).toBe(problem);
    });

    it('keeps the sentence of the service that refused, and never tries again', async () => {
        const { approve, executor, sendEmail, table, activityLog } = setup();
        const id = await approve();
        sendEmail.mockResolvedValue({ error: 'The daily limit of 50 messages is reached.' });

        await executor.carryOut(id);
        await executor.carryOut(id);

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(table.rows[0]).toMatchObject({
            executionState: 'failed',
            executionError: 'The daily limit of 50 messages is reached.',
        });
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({ actionType: ActivityActionType.SAFETY_HELD_ACTION_FAILED }),
        );
    });

    it('says so when the message went into the inbox review, or the permission is gone', async () => {
        const { approve, executor, sendEmail, tools, table } = setup();
        const reviewed = await approve();
        sendEmail.mockResolvedValue({ held: true, messageId: 'm2' });
        await executor.carryOut(reviewed);

        const withoutTool = await approve(COMMIT, 'commitToRepo');
        tools.pop();
        await executor.carryOut(withoutTool);

        expect(table.rows.map((row) => row.executionError)).toEqual(['checkedByInbox', 'toolGone']);
    });

    it('starts what a stopped server had not begun, and only asks about what it had', async () => {
        const { approve, executor, sendEmail, service, table, inbox } = setup();
        await approve();
        const begun = await approve({ ...EMAIL, subject: 'Offer for April' });
        await service.claim(begun);
        const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

        expect(await executor.finishLeftBehind(later(4))).toEqual({ started: 0, closed: 0 });
        expect(await executor.finishLeftBehind(later(61))).toEqual({ started: 1, closed: 1 });
        expect(await executor.finishLeftBehind(later(200))).toEqual({ started: 0, closed: 0 });

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(sendEmail).toHaveBeenCalledWith(EMAIL);
        expect(table.rows.map((row) => row.executionState)).toEqual(['executed', 'failed']);
        expect(table.rows[1].executionError).toBe('interrupted');
        expect(inbox.notice).toHaveBeenCalledTimes(1);
    });
});
