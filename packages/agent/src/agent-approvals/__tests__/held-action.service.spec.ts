import { EventEmitter2 } from '@nestjs/event-emitter';
import { resolveLadder } from '../../safety/trust-ladder';
import type { AgentActionProposal } from '../../entities/agent-action-proposal.entity';
import { AgentApprovalsService } from '../agent-approvals.service';
import { fitsItsFingerprint, HELD_ACTION_MAX_BYTES } from '../held-action';
import { HeldActionService } from '../held-action.service';
import { requiresIndividualDecision } from '../individual-decision';

const NOW = new Date('2026-03-02T09:00:00Z');
const EMAIL = {
    to: ['ann@example.com'],
    subject: 'Offer for March',
    bodyText: 'Hello Ann, here is the offer.',
};

type Row = AgentActionProposal;

function likeToRegExp(pattern: string): RegExp {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped.replace(/%/g, '.*')}$`);
}

function fits(row: Row, where: Record<string, unknown>): boolean {
    return Object.entries(where).every(([key, wanted]) => {
        const value = row[key as keyof Row];
        const pattern = (wanted as { _type?: string; _value?: string } | null) ?? {};
        if (pattern._type === 'like') return likeToRegExp(String(pattern._value)).test(`${value}`);
        return value === wanted;
    });
}

/** The table, as far as the service uses it: an UPDATE changes only rows its WHERE fits. */
function proposalsTable() {
    const rows: Row[] = [];
    return {
        rows,
        create: (row: Partial<Row>) => ({ ...row }) as Row,
        save: jest.fn(async (row: Row) => {
            const saved = { ...row, id: `p${rows.length + 1}` };
            rows.push(saved);
            return saved;
        }),
        find: async ({ where }: { where: Record<string, unknown> }) =>
            rows.filter((row) => fits(row, where)),
        findOne: async ({ where }: { where: Record<string, unknown> }) =>
            rows.find((row) => fits(row, where)) ?? null,
        update: jest.fn(async (where: Record<string, unknown>, patch: Partial<Row>) => {
            const hit = rows.filter((row) => fits(row, where));
            hit.forEach((row) => Object.assign(row, patch));
            return { affected: hit.length };
        }),
    };
}

function setup() {
    const table = proposalsTable();
    const agents = {
        findOne: jest.fn(async () => ({ id: 'a1', userId: 'u1', organizationId: 'org-1' })),
    };
    let level: 'ask' | 'off' = 'ask';
    const ladder = {
        resolve: jest.fn(async () =>
            resolveLadder(
                [
                    {
                        scopeType: 'workspace',
                        scopeId: 'org-1',
                        category: 'message.external',
                        rung: level,
                    },
                ] as never,
                { workspaceScopeId: 'org-1' },
            ),
        ),
    };
    const inbox = {
        proposalPending: jest.fn(async () => undefined),
        proposalDecided: jest.fn(async () => undefined),
        proposalDropped: jest.fn(async () => undefined),
        notice: jest.fn(async () => undefined),
    };
    const approvals = new AgentApprovalsService(
        table as never,
        agents as never,
        inbox as never,
        new EventEmitter2(),
        ladder as never,
    );
    const service = new HeldActionService(
        table as never,
        agents as never,
        approvals,
        ladder as never,
        inbox as never,
    );
    const hold = (args: unknown = EMAIL, tool = 'sendEmail') =>
        service.hold(
            {
                userId: 'u1',
                agentId: 'a1',
                runId: 'r1',
                taskId: 't1',
                tool,
                args,
                category: 'message.external',
                railId: 'ladder',
                rung: 'ask',
            },
            NOW,
        );
    return {
        table,
        inbox,
        ladder,
        approvals,
        service,
        hold,
        switchOff: () => {
            level = 'off';
        },
    };
}

describe('HeldActionService', () => {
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
});
