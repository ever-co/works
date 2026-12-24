import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { RosterProvisionRecord } from '@ever-works/contracts/api';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import { OnboardingChecklistRepository } from '../../database/repositories/onboarding-checklist.repository';
import { OnboardingChecklist } from '../../entities/onboarding-checklist.entity';
import {
    RosterProvisioningService,
    type RosterProvisionInput,
} from '../roster-provisioning.service';

/**
 * A job runtime can hand a roster job over hours late, after the person has
 * pressed again and a newer run has finished, or deliver it twice. The job
 * then finds a record that is not its own to fill and must end without
 * creating or binding anything.
 */
class TestableService extends RosterProvisioningService {
    protected override async sleep(): Promise<void> {}
}

describe.each(agentTestDatabaseEngines())(
    'RosterProvisioningService late jobs ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let checklists: OnboardingChecklistRepository;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            checklists = new OnboardingChecklistRepository(
                dataSource.getRepository(OnboardingChecklist),
            );
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        function worker() {
            let sequence = 0;
            const templates = {
                createFromTemplate: jest.fn(
                    async (_userId: string, slug: string, created: { name?: string }) => {
                        sequence += 1;
                        return { id: `agent-${sequence}`, name: created.name ?? slug };
                    },
                ),
            };
            const agents = { update: jest.fn(async () => ({})), resume: jest.fn(async () => ({})) };
            const agentRepository = { findByUserAndLanes: jest.fn(async () => []) };
            const collaborators = { upsert: jest.fn(async () => ({})) };
            const service = new TestableService(
                templates as never,
                agents as never,
                agentRepository as never,
                collaborators as never,
                checklists,
            );
            return { service, templates, collaborators };
        }

        function queued(): RosterProvisionRecord {
            return {
                runId: randomUUID(),
                blueprintSlug: 'general',
                state: 'queued',
                startedAt: new Date().toISOString(),
                finishedAt: null,
                lanes: [
                    {
                        laneKey: 'coordination',
                        templateSlug: 'workspace-coordinator',
                        requestedName: 'Ada',
                        outcome: 'pending',
                    },
                    {
                        laneKey: 'research',
                        templateSlug: 'lead-researcher',
                        requestedName: 'Research',
                        outcome: 'pending',
                    },
                ],
            };
        }

        function jobOf(userId: string, run: RosterProvisionRecord): RosterProvisionInput {
            return {
                userId,
                tenantId: null,
                organizationId: null,
                runId: run.runId,
                blueprintSlug: run.blueprintSlug,
                lanes: run.lanes.map((lane) => ({
                    laneKey: lane.laneKey,
                    name: lane.requestedName,
                })),
            };
        }

        async function press(userId: string): Promise<RosterProvisionRecord> {
            await checklists.ensure(userId, null);
            const stored = await checklists.findStoredProvisioning(userId, null);
            if (!stored) throw new Error('the checklist row is missing');
            const run = queued();
            const started = await checklists.startProvisioningIfUnchanged(stored, run);
            if (!started) throw new Error('the press did not start a run');
            return run;
        }

        async function finish(
            userId: string,
            run: RosterProvisionRecord,
        ): Promise<RosterProvisionRecord> {
            const done: RosterProvisionRecord = {
                ...run,
                state: 'ready',
                finishedAt: new Date().toISOString(),
            };
            await checklists.patch(userId, null, { provisioning: done });
            return done;
        }

        it('ends the old job when a newer run was started and finished before it arrived', async () => {
            const userId = randomUUID();
            const oldRun = await press(userId);
            const newRun = await finish(userId, await press(userId));
            const late = worker();

            const result = await late.service.execute(jobOf(userId, oldRun));

            expect(late.templates.createFromTemplate).not.toHaveBeenCalled();
            expect(late.collaborators.upsert).not.toHaveBeenCalled();
            expect(result).toEqual(newRun);
            const row = await checklists.find(userId, null);
            expect(row?.provisioning).toEqual(newRun);
        });

        it('ends a second delivery of a run that already finished', async () => {
            const userId = randomUUID();
            const done = await finish(userId, await press(userId));
            const again = worker();

            await again.service.execute(jobOf(userId, done));

            expect(again.templates.createFromTemplate).not.toHaveBeenCalled();
            const row = await checklists.find(userId, null);
            expect(row?.provisioning).toEqual(done);
        });

        it('runs the job of the run the record names, to the end', async () => {
            const userId = randomUUID();
            const run = await press(userId);
            const own = worker();

            const result = await own.service.execute(jobOf(userId, run));

            expect(own.templates.createFromTemplate).toHaveBeenCalledTimes(2);
            expect(result.state).toBe('ready');
            const row = await checklists.find(userId, null);
            expect(row?.provisioning?.runId).toBe(run.runId);
            expect(row?.provisioning?.state).toBe('ready');
        });
    },
);
