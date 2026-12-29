import { EventEmitter2 } from '@nestjs/event-emitter';
import { AGENT_GIT_FACADE } from '../../agents/agent-git-facade';
import type { AgentActionProposal } from '../../entities/agent-action-proposal.entity';
import { resolveLadder } from '../../safety/trust-ladder';
import { AgentApprovalsService } from '../agent-approvals.service';
import { HeldActionCheckService } from '../held-action-check.service';
import { HeldActionService } from '../held-action.service';

export const NOW = new Date('2026-03-02T09:00:00Z');

/** Only the date stands still: the benches wait on real timers. */
export function pinToday(): void {
    beforeEach(() => {
        jest.useFakeTimers({
            now: NOW,
            doNotFake: [
                'hrtime',
                'nextTick',
                'performance',
                'queueMicrotask',
                'setImmediate',
                'clearImmediate',
                'setInterval',
                'clearInterval',
                'setTimeout',
                'clearTimeout',
            ],
        });
    });
    afterEach(() => {
        jest.useRealTimers();
    });
}

export const EMAIL = {
    to: ['ann@example.com'],
    subject: 'Offer for March',
    bodyText: 'Hello Ann, here is the offer.',
};

export const COMMIT = {
    message: 'Update the prices',
    branch: 'prices',
    files: [{ path: 'prices.md', body: 'New prices' }],
};

type Row = AgentActionProposal;

function likeToRegExp(pattern: string): RegExp {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped.replace(/%/g, '.*')}$`);
}

type Operator = { _type?: string; _value?: unknown };

const OPERATORS: Record<string, (value: unknown, wanted: unknown) => boolean> = {
    like: (value, wanted) => likeToRegExp(String(wanted)).test(`${value}`),
    isNull: (value) => value === null || value === undefined,
    lessThan: (value, wanted) => (value as Date) < (wanted as Date),
    moreThan: (value, wanted) => (value as string) > (wanted as string),
};

function fits(row: Row, where: Record<string, unknown>): boolean {
    return Object.entries(where).every(([key, wanted]) => {
        const value = row[key as keyof Row];
        const { _type, _value } = (wanted as Operator | null) ?? {};
        const operator = _type ? OPERATORS[_type] : undefined;
        if (operator) return operator(value, _value);
        return value === wanted;
    });
}

/** The table, as far as the services use it: an UPDATE changes only rows its WHERE fits. */
function proposalsTable() {
    const rows: Row[] = [];
    return {
        rows,
        create: (row: Partial<Row>) => ({ ...row }) as Row,
        save: jest.fn(async (row: Row) => {
            const saved = { ...row, id: `p${rows.length + 1}` };
            rows.push(saved);
            return { ...saved };
        }),
        find: jest.fn(
            async ({ where, take }: { where: Record<string, unknown>; take?: number }) =>
                rows
                    .filter((row) => fits(row, where))
                    .slice(0, take)
                    .map((row) => ({ ...row })),
        ),
        findOne: async ({ where }: { where: Record<string, unknown> }) => {
            const row = rows.find((candidate) => fits(candidate, where));
            return row ? { ...row } : null;
        },
        update: jest.fn(async (where: Record<string, unknown>, patch: Partial<Row>) => {
            const hit = rows.filter((row) => fits(row, where));
            hit.forEach((row) => Object.assign(row, patch));
            return { affected: hit.length };
        }),
    };
}

/** The real approvals and held-action services on one table in memory. */
export function heldActionBench() {
    const table = proposalsTable();
    const agent = {
        id: 'a1',
        userId: 'u1',
        organizationId: 'org-1',
        tenantId: 't-1',
        workId: 'w1',
    };
    const agents = { findOne: jest.fn(async () => agent) };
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
        proposalReminder: jest.fn(async () => undefined),
        notice: jest.fn(async () => undefined),
    };
    const git = { branchHead: jest.fn(async (): Promise<string | null> => 'sha-1') };
    const events = new EventEmitter2();
    const moduleRef = {
        get: (token: unknown) => (token === AGENT_GIT_FACADE ? git : undefined),
    };
    const check = new HeldActionCheckService(agents as never, moduleRef as never);
    const approvals = new AgentApprovalsService(
        table as never,
        agents as never,
        inbox as never,
        events,
        ladder as never,
        check,
    );
    const service = new HeldActionService(
        table as never,
        agents as never,
        approvals,
        ladder as never,
        check,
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
                category: tool === 'sendEmail' ? 'message.external' : 'publish.external',
                railId: 'ladder',
                rung: 'ask',
            },
            NOW,
        );
    return {
        table,
        agent,
        inbox,
        ladder,
        git,
        events,
        approvals,
        service,
        hold,
        switchOff: () => {
            level = 'off';
        },
    };
}
