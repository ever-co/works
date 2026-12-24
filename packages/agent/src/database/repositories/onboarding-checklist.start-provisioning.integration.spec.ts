import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { RosterProvisionRecord, RosterProvisionState } from '@ever-works/contracts/api';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { OnboardingChecklist } from '../../entities/onboarding-checklist.entity';
import { OnboardingChecklistRepository } from './onboarding-checklist.repository';

/**
 * Pressing "Create my agents" starts a run only through this claim. It runs on
 * a real database because the fault it once had lived in the database: Postgres
 * keeps a row's update time to the microsecond and the app reads it to the
 * millisecond, so a claim guarded on that time never started a run there.
 */
describe.each(agentTestDatabaseEngines())(
    'OnboardingChecklistRepository.startProvisioningIfUnchanged ($name)',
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

        function runRecord(state: RosterProvisionState = 'queued'): RosterProvisionRecord {
            return {
                runId: randomUUID(),
                blueprintSlug: 'general',
                state,
                startedAt: new Date().toISOString(),
                finishedAt: null,
                lanes: [
                    {
                        laneKey: 'research',
                        templateSlug: 'research-analyst',
                        requestedName: 'Research',
                        outcome: 'pending',
                    },
                ],
            };
        }

        async function personWithChecklist(): Promise<string> {
            const userId = randomUUID();
            await checklists.ensure(userId, null);
            return userId;
        }

        async function press(
            userId: string,
        ): Promise<{ started: boolean; run: RosterProvisionRecord }> {
            const stored = await checklists.findStoredProvisioning(userId, null);
            if (!stored) throw new Error('the checklist row is missing');
            const run = runRecord();
            const started = await checklists.startProvisioningIfUnchanged(stored, run);
            return { started, run };
        }

        it('starts the run of every single press, 200 of 200', async () => {
            let started = 0;
            for (let attempt = 0; attempt < 200; attempt += 1) {
                const userId = await personWithChecklist();
                const outcome = await press(userId);
                if (outcome.started) started += 1;
            }
            expect(started).toBe(200);
        });

        it('stores the run it started', async () => {
            const userId = await personWithChecklist();

            const { run } = await press(userId);

            const row = await checklists.find(userId, null);
            expect(row?.provisioning).toEqual(run);
        });

        it('starts exactly one run when two tabs press at once', async () => {
            for (let attempt = 0; attempt < 25; attempt += 1) {
                const userId = await personWithChecklist();
                const stored = await checklists.findStoredProvisioning(userId, null);
                if (!stored) throw new Error('the checklist row is missing');
                const firstTab = runRecord();
                const secondTab = runRecord();

                const outcomes = await Promise.all([
                    checklists.startProvisioningIfUnchanged(stored, firstTab),
                    checklists.startProvisioningIfUnchanged(stored, secondTab),
                ]);

                expect(outcomes.filter(Boolean)).toHaveLength(1);
                const row = await checklists.find(userId, null);
                const winner = outcomes[0] ? firstTab : secondTab;
                expect(row?.provisioning?.runId).toBe(winner.runId);
            }
        });

        it('refuses a press that read the record before another run started', async () => {
            const userId = await personWithChecklist();
            const readBeforeTheRun = await checklists.findStoredProvisioning(userId, null);
            if (!readBeforeTheRun) throw new Error('the checklist row is missing');
            await press(userId);

            const started = await checklists.startProvisioningIfUnchanged(
                readBeforeTheRun,
                runRecord(),
            );

            expect(started).toBe(false);
        });

        it.each(['ready', 'partial', 'failed'] as const)(
            'starts again after a run that ended %s',
            async (ending) => {
                const userId = await personWithChecklist();
                const { run } = await press(userId);
                await checklists.patch(userId, null, {
                    provisioning: { ...run, state: ending, finishedAt: new Date().toISOString() },
                });

                const again = await press(userId);

                expect(again.started).toBe(true);
                const row = await checklists.find(userId, null);
                expect(row?.provisioning?.runId).toBe(again.run.runId);
            },
        );

        it('is not refused by a write to another field of the same row', async () => {
            const userId = await personWithChecklist();
            const stored = await checklists.findStoredProvisioning(userId, null);
            if (!stored) throw new Error('the checklist row is missing');
            await checklists.patch(userId, null, { evaluatedAt: new Date() });

            const started = await checklists.startProvisioningIfUnchanged(stored, runRecord());

            expect(started).toBe(true);
        });
    },
);
