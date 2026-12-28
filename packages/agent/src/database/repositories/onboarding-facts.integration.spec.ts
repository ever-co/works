import { randomUUID } from 'node:crypto';
import { DataSource, type Repository } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';
import { AgentActionProposal } from '../../entities/agent-action-proposal.entity';
import { AgentEscalation } from '../../entities/agent-escalation.entity';
import { AgentRun } from '../../entities/agent-run.entity';
import { InboxItem } from '../../entities/inbox-item.entity';
import { Task, TaskPriority, TaskStatus } from '../../entities/task.entity';
import type { OwnershipScope } from '../ownership-scope';
import { OnboardingFactsRepository } from './onboarding-facts.repository';

const SOFIA = '11111111-1111-4111-8111-111111111111';
const TOMAS = '22222222-2222-4222-8222-222222222222';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT = '99999999-9999-4999-8999-999999999999';
const ORG = '55555555-5555-4555-8555-555555555555';
const PERSONAL: OwnershipScope = { tenantId: TENANT, organizationId: null };
const COMPANY: OwnershipScope = { tenantId: TENANT, organizationId: ORG };

describe('OnboardingFactsRepository', () => {
    let dataSource: DataSource;
    let tasks: Repository<Task>;
    let runs: Repository<AgentRun>;
    let proposals: Repository<AgentActionProposal>;
    let escalations: Repository<AgentEscalation>;
    let inboxItems: Repository<InboxItem>;
    let facts: OnboardingFactsRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        tasks = dataSource.getRepository(Task);
        runs = dataSource.getRepository(AgentRun);
        proposals = dataSource.getRepository(AgentActionProposal);
        escalations = dataSource.getRepository(AgentEscalation);
        inboxItems = dataSource.getRepository(InboxItem);
        facts = new OnboardingFactsRepository(tasks, proposals, escalations, inboxItems);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await runs.clear();
        await tasks.clear();
        await proposals.clear();
        await escalations.clear();
        await inboxItems.clear();
    });

    function saveTask(over: Partial<Task> = {}): Promise<Task> {
        return tasks.save(
            tasks.create({
                userId: SOFIA,
                slug: `T-${randomUUID()}`,
                title: 'Compare three suppliers',
                status: TaskStatus.IN_PROGRESS,
                priority: TaskPriority.P3,
                createdByType: 'user',
                createdById: SOFIA,
                tenantId: TENANT,
                organizationId: null,
                ...over,
            } as Partial<Task>),
        );
    }

    function saveRun(taskId: string, status: AgentRun['status']): Promise<AgentRun> {
        return runs.save(
            runs.create({ agentId: AGENT, userId: SOFIA, taskId, status, triggerKind: 'task' }),
        );
    }

    function saveProposal(over: Partial<AgentActionProposal> = {}): Promise<AgentActionProposal> {
        return proposals.save(
            proposals.create({
                userId: SOFIA,
                agentId: AGENT,
                actionType: 'other',
                title: 'Send the offer',
                payload: {},
                riskFlags: [],
                status: 'pending',
                createdAt: new Date('2026-09-14T06:00:00.000Z'),
                updatedAt: new Date('2026-09-14T06:00:00.000Z'),
                tenantId: TENANT,
                organizationId: null,
                ...over,
            }),
        );
    }

    function saveEscalation(over: Partial<AgentEscalation> = {}): Promise<AgentEscalation> {
        return escalations.save(
            escalations.create({
                userId: SOFIA,
                reasonCode: 'gate-exhausted' as AgentEscalation['reasonCode'],
                status: 'open',
                summary: 'The check failed three times.',
                decisionNeeded: 'Try again or stop?',
                tenantId: TENANT,
                organizationId: null,
                ...over,
            }),
        );
    }

    function saveQuestion(over: Partial<InboxItem> = {}): Promise<InboxItem> {
        return inboxItems.save(
            inboxItems.create({
                userId: SOFIA,
                kind: 'question',
                title: 'Which headline?',
                body: 'Which headline?',
                sourceType: 'agent-run',
                status: 'open',
                tenantId: TENANT,
                organizationId: null,
                ...over,
            }),
        );
    }

    describe('findShippedTask', () => {
        it('finds nothing while the only run is still going', async () => {
            const task = await saveTask();
            await saveRun(task.id, 'running');

            expect(await facts.findShippedTask(SOFIA, PERSONAL)).toBeNull();
        });

        it('finds the completed run of a Task that is still in progress', async () => {
            const task = await saveTask();
            const run = await saveRun(task.id, 'completed');

            expect(await facts.findShippedTask(SOFIA, PERSONAL)).toEqual({
                kind: 'run',
                id: run.id,
            });
        });

        it('finds a done Task that no Agent ever ran', async () => {
            const task = await saveTask({ status: TaskStatus.DONE });

            expect(await facts.findShippedTask(SOFIA, PERSONAL)).toEqual({
                kind: 'task',
                id: task.id,
            });
        });

        it("ignores another person's Task and another workspace's Task", async () => {
            const foreign = await saveTask({ userId: TOMAS, status: TaskStatus.DONE });
            await saveRun(foreign.id, 'completed');
            const inCompany = await saveTask({ organizationId: ORG });
            await saveRun(inCompany.id, 'completed');

            expect(await facts.findShippedTask(SOFIA, PERSONAL)).toBeNull();
            expect((await facts.findShippedTask(SOFIA, COMPANY))?.kind).toBe('run');
        });
    });

    describe('findAnsweredDecision', () => {
        it('finds an approval this person answered', async () => {
            const row = await saveProposal({ status: 'rejected', decidedById: SOFIA });

            expect(await facts.findAnsweredDecision(SOFIA, PERSONAL)).toEqual({
                kind: 'approval',
                id: row.id,
            });
        });

        it('finds an escalation this person resolved', async () => {
            const row = await saveEscalation({ status: 'resolved', resolvedByUserId: SOFIA });

            expect(await facts.findAnsweredDecision(SOFIA, PERSONAL)).toEqual({
                kind: 'escalation',
                id: row.id,
            });
        });

        it("finds an Agent's question this person answered", async () => {
            await saveQuestion();
            const row = await saveQuestion({ status: 'answered' });

            expect(await facts.findAnsweredDecision(SOFIA, PERSONAL)).toEqual({
                kind: 'question',
                id: row.id,
            });
        });

        it('does not count what a guardrail approved or the platform closed', async () => {
            await saveProposal({ status: 'approved', decidedVia: 'guardrail' });
            await saveEscalation({ status: 'resolved', resolvedByUserId: null });
            await saveQuestion({ status: 'archived' });

            expect(await facts.findAnsweredDecision(SOFIA, PERSONAL)).toBeNull();
        });
    });

    it('counts what waits on this person in this workspace only', async () => {
        await saveProposal();
        await saveProposal({ status: 'approved', decidedById: SOFIA });
        await saveProposal({ organizationId: ORG });
        await saveEscalation();
        await saveEscalation({ userId: TOMAS });
        await saveQuestion();
        await saveQuestion({ status: 'answered' });
        await saveQuestion({ kind: 'notice' });

        expect(await facts.countOpenDecisions(SOFIA, PERSONAL)).toBe(3);
        expect(await facts.countOpenDecisions(SOFIA, COMPANY)).toBe(1);
    });
});
