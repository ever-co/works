// Only a DI token here. The real barrel loads the whole platform, sign-in included.
jest.mock('@ever-works/agent/schedules', () => ({ SchedulesService: class {} }));

import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { OnboardingChecklistRepository } from '@ever-works/agent/database';
import { OnboardingChecklist } from '@ever-works/agent/entities';
import type { RosterProvisionRecord } from '@ever-works/contracts/api';
import {
    CHECKLIST_CACHE_MS,
    CHECKLIST_COMPLETED_SHOWN_MS,
    CHECKLIST_FACT_BUDGET_MS,
    OnboardingChecklistService,
} from './onboarding-checklist.service';

const PERSONAL = { tenantId: 'tenant-1', organizationId: null };
const COMPANY = { tenantId: 'tenant-1', organizationId: 'org-1' };
const READY_ROSTER = {
    runId: 'roster-run',
    state: 'ready',
    lanes: [],
} as unknown as RosterProvisionRecord;

describe('OnboardingChecklistService', () => {
    let dataSource: DataSource;
    let checklists: OnboardingChecklistRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [OnboardingChecklist],
            synchronize: true,
        });
        await dataSource.initialize();
        checklists = new OnboardingChecklistRepository(
            dataSource.getRepository(OnboardingChecklist),
        );
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    function harness() {
        const sofia = randomUUID();
        const facts = {
            findShippedTask: jest.fn(async (): Promise<unknown> => null),
            findAnsweredDecision: jest.fn(async (): Promise<unknown> => null),
            countOpenDecisions: jest.fn(async () => 3),
        };
        const page = { items: [] as { id: string }[], degradedSources: [] as string[] };
        const schedules = { getPage: jest.fn(async () => page) };
        const agents = { findByUserAndLanes: jest.fn(async () => [{ id: 'a' }, { id: 'b' }]) };
        const notConnected = { connected: false, providerId: null, checkedAt: new Date() };
        const provider = { check: jest.fn(async (): Promise<unknown> => notConnected) };
        const service = new OnboardingChecklistService(
            checklists,
            facts as never,
            schedules as never,
            agents as never,
            provider as never,
        );
        return { sofia, facts, page, schedules, provider, service };
    }

    /** Every fact but the roster is there; the roster goes through the store. */
    async function satisfyAll({ sofia, facts, page, provider }: ReturnType<typeof harness>) {
        facts.findShippedTask.mockResolvedValue({ kind: 'run', id: 'run-1' });
        facts.findAnsweredDecision.mockResolvedValue({ kind: 'approval', id: 'approval-1' });
        page.items = [{ id: 'task:1' }];
        provider.check.mockResolvedValue({
            connected: true,
            providerId: 'openrouter',
            checkedAt: new Date(),
        });
        await checklists.patch(sofia, null, {
            provisioning: READY_ROSTER,
            rosterAcknowledgedAt: new Date(),
        });
    }

    async function makeOlder(userId: string, field: 'evaluatedAt' | 'completedAt', ms: number) {
        await checklists.patch(userId, null, { [field]: new Date(Date.now() - ms) });
    }

    it('starts a new person at 0 of 5 and creates the row on the first read', async () => {
        const { sofia, service } = harness();
        expect(await checklists.find(sofia, null)).toBeNull();

        const answer = await service.read(sofia, PERSONAL);

        expect(answer).toMatchObject({
            doneCount: 0,
            applicableCount: 5,
            skippedCount: 0,
            hidden: false,
            dismissed: false,
            completedAt: null,
            context: { openDecisions: 3, rosterAgentCount: 2, hasProvider: false },
        });
        expect(await checklists.find(sofia, null)).not.toBeNull();
    });

    it('marks what the person already did, with what proves it', async () => {
        const world = harness();
        await satisfyAll(world);

        const answer = await world.service.read(world.sofia, PERSONAL);

        expect(answer.doneCount).toBe(5);
        expect(answer.completedAt).not.toBeNull();
        expect(answer.milestones.connectProvider).toMatchObject({
            status: 'done',
            evidenceKind: 'connection',
            evidenceId: 'openrouter',
        });
        expect(answer.milestones.meetAgents.evidenceId).toBe('roster-run');
        expect(answer.context.hasProvider).toBe(true);
    });

    it('keeps "Meet your agents" open until the introduction was read', async () => {
        const { sofia, service } = harness();
        await checklists.patch(sofia, null, { provisioning: READY_ROSTER });

        const answer = await service.read(sofia, PERSONAL);

        expect(answer.milestones.meetAgents.status).toBe('pending');
    });

    it('reads each fact at most once a minute, and never again once it is done', async () => {
        const { sofia, facts, service } = harness();
        facts.findShippedTask.mockResolvedValue({ kind: 'task', id: 'task-1' });

        await service.read(sofia, PERSONAL);
        await service.read(sofia, PERSONAL);
        expect(facts.findAnsweredDecision).toHaveBeenCalledTimes(1);

        await makeOlder(sofia, 'evaluatedAt', CHECKLIST_CACHE_MS);
        await service.read(sofia, PERSONAL);
        expect(facts.findAnsweredDecision).toHaveBeenCalledTimes(2);
        expect(facts.findShippedTask).toHaveBeenCalledTimes(1);
    });

    it('says "could not check" for a fact that fails, and still answers the rest', async () => {
        const { sofia, facts, page, service } = harness();
        facts.findShippedTask.mockRejectedValue(new Error('database is busy'));
        facts.findAnsweredDecision.mockResolvedValue({ kind: 'approval', id: 'approval-1' });
        page.degradedSources = ['mission'];

        const answer = await service.read(sofia, PERSONAL);

        expect(answer.milestones.shipTask).toEqual({ status: 'pending', unknown: true });
        expect(answer.milestones.scheduleJob).toEqual({ status: 'pending', unknown: true });
        expect(answer.milestones.resolveDecision.status).toBe('done');
        expect(answer.doneCount).toBe(1);
    });

    it('does not wait for a slow provider, and counts its answer when it comes', async () => {
        // `Date` stays real: TypeORM recognises a date column by the `Date` it was declared with.
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'Date'] });
        const { sofia, provider, service } = harness();
        let answerNow: (result: unknown) => void = () => undefined;
        provider.check.mockReturnValue(new Promise((resolve) => (answerNow = resolve)));

        const reading = service.read(sofia, PERSONAL);
        await jest.advanceTimersByTimeAsync(CHECKLIST_FACT_BUDGET_MS);
        const first = await reading;
        expect(first.milestones.connectProvider).toEqual({ status: 'pending', unknown: true });

        answerNow({ connected: true, providerId: 'openrouter', checkedAt: new Date() });
        await jest.advanceTimersByTimeAsync(0);
        const second = await service.read(sofia, PERSONAL);
        expect(second.milestones.connectProvider.status).toBe('done');
    });

    it('takes a skipped milestone out of the count and brings it back', async () => {
        const { sofia, service } = harness();

        const skipped = await service.skip(sofia, PERSONAL, 'scheduleJob');
        expect(skipped).toMatchObject({ applicableCount: 4, skippedCount: 1 });
        expect(await service.skip(sofia, PERSONAL, 'scheduleJob')).toMatchObject({
            skippedCount: 1,
        });

        const back = await service.unskip(sofia, PERSONAL, 'scheduleJob');
        expect(back.milestones.scheduleJob.status).toBe('pending');
        expect(back.applicableCount).toBe(5);
    });

    it('completes on the applicable milestones only, and never on five skipped ones', async () => {
        const world = harness();
        await satisfyAll(world);
        world.page.items = [];

        expect((await world.service.read(world.sofia, PERSONAL)).completedAt).toBeNull();
        const done = await world.service.skip(world.sofia, PERSONAL, 'scheduleJob');
        expect(done.completedAt).not.toBeNull();

        const empty = harness();
        await empty.service.skip(empty.sofia, PERSONAL, 'connectProvider');
        await empty.service.skip(empty.sofia, PERSONAL, 'meetAgents');
        await empty.service.skip(empty.sofia, PERSONAL, 'shipTask');
        await empty.service.skip(empty.sofia, PERSONAL, 'resolveDecision');
        const allSkipped = await empty.service.skip(empty.sofia, PERSONAL, 'scheduleJob');
        expect(allSkipped).toMatchObject({ applicableCount: 0, completedAt: null });
    });

    it('keeps a done milestone done when the client tries to skip it', async () => {
        const { sofia, facts, service } = harness();
        facts.findShippedTask.mockResolvedValue({ kind: 'task', id: 'task-1' });
        await service.read(sofia, PERSONAL);

        const answer = await service.skip(sofia, PERSONAL, 'shipTask');

        expect(answer.milestones.shipTask.status).toBe('done');
    });

    it('checks nothing while the card is hidden, and shows it again on request', async () => {
        const { sofia, provider, service } = harness();

        const hidden = await service.hide(sofia, PERSONAL);
        expect(hidden).toMatchObject({ hidden: true, context: { openDecisions: null } });
        await service.read(sofia, PERSONAL);
        expect(provider.check).not.toHaveBeenCalled();

        const shown = await service.show(sofia, PERSONAL);
        expect(shown.hidden).toBe(false);
        expect(provider.check).toHaveBeenCalledTimes(1);
    });

    it('puts a completed card away after seven days, and Help can still bring it back', async () => {
        const world = harness();
        await satisfyAll(world);
        await world.service.read(world.sofia, PERSONAL);
        await makeOlder(world.sofia, 'completedAt', CHECKLIST_COMPLETED_SHOWN_MS);

        expect((await world.service.read(world.sofia, PERSONAL)).dismissed).toBe(true);
        expect(await world.service.show(world.sofia, PERSONAL)).toMatchObject({
            dismissed: false,
            doneCount: 5,
        });
        expect((await world.service.dismiss(world.sofia, PERSONAL)).dismissed).toBe(true);
    });

    it('keeps one checklist per workspace', async () => {
        const { sofia, facts, service } = harness();
        await service.skip(sofia, PERSONAL, 'shipTask');

        const company = await service.read(sofia, COMPANY);

        expect(company.skippedCount).toBe(0);
        expect(facts.findAnsweredDecision).toHaveBeenLastCalledWith(sofia, COMPANY);
    });
});
