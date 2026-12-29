import { fitsItsFingerprint, HELD_ACTION_MAX_BYTES } from '../held-action';
import {
    HeldActionChangedException,
    HeldActionOverdueException,
} from '../held-action-check.service';
import { requiresIndividualDecision } from '../individual-decision';
import { COMMIT, EMAIL, heldActionBench as setup, NOW, pinToday } from './held-action.fixture';

const DAY_MS = 24 * 60 * 60 * 1000;
const afterDays = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

describe('HeldActionService', () => {
    pinToday();

    it('keeps a stopped message with its exact content for 14 days', async () => {
        const { hold, table } = setup();

        const held = await hold();

        expect(held?.expiresAt).toEqual(new Date('2026-03-16T09:00:00Z'));
        const [row] = table.rows;
        expect(row).toMatchObject({
            status: 'pending',
            executionState: 'pending',
            actionType: 'send_message',
            title: 'Send "Offer for March" to ann@example.com',
            category: 'message.external',
            railId: 'ladder',
            rung: 'ask',
            payload: { kind: 'held-tool-call', tool: 'sendEmail', args: EMAIL, heldTaskId: 't1' },
        });
        expect(fitsItsFingerprint(row)).toBe(true);
        expect(requiresIndividualDecision(row)).toBe(true);
    });

    it('sees that the kept content was changed in the database', async () => {
        const { hold, table } = setup();
        await hold();
        const [row] = table.rows;

        row.payload = { ...row.payload, args: { ...EMAIL, to: ['mallory@example.com'] } };

        expect(fitsItsFingerprint(row)).toBe(false);
    });

    it('answers the same call twice with the one decision that waits', async () => {
        const { hold, table } = setup();

        const first = await hold();
        const again = await hold();

        expect(again).toEqual(first);
        expect(table.rows).toHaveLength(1);
    });

    it('asks again when the first decision about the same call is over', async () => {
        const { hold, table, approvals } = setup();
        const first = await hold();
        await approvals.decide('u1', first?.decisionId ?? '', 'rejected');

        const again = await hold();

        expect(again?.decisionId).not.toBe(first?.decisionId);
        expect(table.rows).toHaveLength(2);
    });

    it.each([
        ['a key in the text', { ...EMAIL, bodyText: `Use ghp_${'a1B2'.repeat(9)} to sign in` }],
        ['too much text', { ...EMAIL, bodyText: 'x'.repeat(HELD_ACTION_MAX_BYTES) }],
        ['no recipient', { ...EMAIL, to: [] }],
    ])('keeps nothing with %s', async (_name, args) => {
        const { hold, table } = setup();

        expect(await hold(args)).toBeNull();
        expect(table.rows).toHaveLength(0);
    });

    it('keeps no commit that takes what the run had prepared', async () => {
        const { hold, table } = setup();

        expect(await hold({ message: 'Fix the title' }, 'commitToRepo')).toBeNull();
        expect(table.rows).toHaveLength(0);
    });

    it('lets one caller carry an approved action out', async () => {
        const { hold, approvals, service, table } = setup();
        const held = await hold();
        const id = held?.decisionId ?? '';

        expect(await service.claim(id)).toBe(false);
        await approvals.decide('u1', id, 'approved');
        const claims = await Promise.all([service.claim(id), service.claim(id)]);

        expect(claims.filter(Boolean)).toHaveLength(1);
        await service.markExecuted(id, NOW);
        expect(table.rows[0]).toMatchObject({ executionState: 'executed', executedAt: NOW });
        expect(await service.claim(id)).toBe(false);
    });

    it('stores a refusal without the key it quotes', async () => {
        const { hold, approvals, service, table } = setup();
        const id = (await hold())?.decisionId ?? '';
        await approvals.decide('u1', id, 'approved');
        await service.claim(id);

        await service.markFailed(id, `401 for ghp_${'a1B2'.repeat(9)}`);

        expect(table.rows[0].executionState).toBe('failed');
        expect(table.rows[0].executionError).toContain('401 for');
        expect(table.rows[0].executionError).not.toContain('ghp_a1B2');
    });

    it('throws a rejected action away', async () => {
        const { hold, approvals, service, table } = setup();
        const id = (await hold())?.decisionId ?? '';

        await approvals.decide('u1', id, 'rejected');

        expect(table.rows[0]).toMatchObject({ status: 'rejected', executionState: 'discarded' });
        expect(await service.claim(id)).toBe(false);
    });

    it('drops what waits once its kind of work is switched off, and says so', async () => {
        const { hold, service, switchOff, table, inbox } = setup();
        await hold();
        expect(await service.discardSwitchedOff('u1')).toBe(0);

        switchOff();

        expect(await service.discardSwitchedOff('u1')).toBe(1);
        expect(table.rows[0]).toMatchObject({
            status: 'rejected',
            decidedVia: 'guardrail',
            executionState: 'discarded',
        });
        expect(inbox.proposalDropped).toHaveBeenCalledWith('p1');
        expect(inbox.notice).toHaveBeenCalledWith(
            'u1',
            expect.objectContaining({ body: expect.stringContaining('switched off') }),
        );
    });

    it('reads the levels of an Agent once for all that waits', async () => {
        const { hold, ladder, service, switchOff } = setup();
        await hold();
        await hold({ ...EMAIL, subject: 'Offer for April' });
        switchOff();
        ladder.resolve.mockClear();

        expect(await service.discardSwitchedOff('u1')).toBe(2);
        expect(ladder.resolve).toHaveBeenCalledTimes(1);
    });

    it('asks again when the branch moved, and takes the confirmation of exactly that state', async () => {
        const { hold, approvals, git, table } = setup();
        const id = (await hold(COMMIT, 'commitToRepo'))?.decisionId ?? '';
        git.branchHead.mockResolvedValue('sha-2');

        await expect(approvals.decide('u1', id, 'approved')).rejects.toBeInstanceOf(
            HeldActionChangedException,
        );
        expect(table.rows[0]).toMatchObject({
            status: 'pending',
            staleReason: 'branchMoved:sha-2',
        });

        git.branchHead.mockResolvedValue('sha-3');
        await expect(
            approvals.decide('u1', id, 'approved', { confirmedChange: 'branchMoved:sha-2' }),
        ).rejects.toMatchObject({ staleReason: 'branchMoved:sha-3' });

        await approvals.decide('u1', id, 'approved', { confirmedChange: 'branchMoved:sha-3' });
        expect(table.rows[0].status).toBe('approved');
    });

    it('takes an approval when the branch can not be read', async () => {
        const { hold, approvals, git, table } = setup();
        const id = (await hold(COMMIT, 'commitToRepo'))?.decisionId ?? '';
        git.branchHead.mockRejectedValue(new Error('no answer'));

        await approvals.decide('u1', id, 'approved');

        expect(table.rows[0].status).toBe('approved');
    });

    it('reminds once after 7 days, and drops the action after 14', async () => {
        const { hold, service, inbox, table } = setup();
        await hold();

        expect(await service.sweepWaiting(afterDays(6))).toMatchObject({ reminded: 0 });
        expect(await service.sweepWaiting(afterDays(7))).toMatchObject({ reminded: 1 });
        expect(await service.sweepWaiting(afterDays(8))).toMatchObject({ reminded: 0 });
        expect(inbox.proposalReminder.mock.calls).toEqual([
            [
                'p1',
                {
                    title: 'Still waiting for your answer: Send "Offer for March" to ann@example.com',
                    message: 'Without an answer it is dropped on 2026-03-16 and nothing happens.',
                },
            ],
        ]);

        expect(await service.sweepWaiting(afterDays(14))).toMatchObject({ expired: 1 });
        expect(await service.sweepWaiting(afterDays(15))).toMatchObject({ expired: 0 });
        expect(table.rows[0]).toMatchObject({ status: 'rejected', executionState: 'expired' });
        expect(inbox.proposalDropped).toHaveBeenCalledTimes(1);
        expect(inbox.notice).toHaveBeenCalledTimes(1);
    });

    it('takes no approval after the last day, even before the row is dropped', async () => {
        const { hold, approvals, table } = setup();
        const id = (await hold())?.decisionId ?? '';
        jest.setSystemTime(afterDays(14));

        await expect(approvals.decide('u1', id, 'approved')).rejects.toBeInstanceOf(
            HeldActionOverdueException,
        );

        expect(table.rows[0].status).toBe('pending');
    });

    it('reads the levels of an Agent once in a pass over all that waits', async () => {
        const { hold, ladder, service } = setup();
        await hold();
        await hold({ ...EMAIL, subject: 'Offer for April' });
        ladder.resolve.mockClear();

        await service.sweepWaiting(afterDays(1));

        expect(ladder.resolve).toHaveBeenCalledTimes(1);
    });

    it('looks at the other rows when one can not be written', async () => {
        const { hold, service, table } = setup();
        await hold();
        await hold({ ...EMAIL, subject: 'Offer for April' });
        table.update.mockRejectedValueOnce(new Error('no answer'));

        expect(await service.sweepWaiting(afterDays(14))).toMatchObject({ expired: 1 });
        expect(await service.sweepWaiting(afterDays(14))).toMatchObject({ expired: 1 });
    });
});
