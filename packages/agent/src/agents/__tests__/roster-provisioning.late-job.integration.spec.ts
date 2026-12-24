import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { RosterProvisionRecord } from '@ever-works/contracts/api';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import { OnboardingChecklistRepository } from '../../database/repositories/onboarding-checklist.repository';
import { type Agent, AgentStatus } from '../../entities/agent.entity';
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

/** A point a job waits at until the test opens it, telling the test it got there. */
function gate() {
    let open = () => {};
    let arrive = () => {};
    const opened = new Promise<void>((resolve) => (open = resolve));
    const reached = new Promise<void>((resolve) => (arrive = resolve));
    const pass = async () => {
        arrive();
        await opened;
    };
    return { open: () => open(), reached, pass };
}

/** The person's Agent on a lane, as the repository returns it. */
function agentOnLane(id: string, lane: string, status: AgentStatus): Agent {
    return { id, name: id, lane, status, organizationId: null } as Agent;
}

const PERSONAL_SCOPE = { tenantId: null, organizationId: null };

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
            const agentRepository = {
                findByUserAndLanes: jest.fn(async (): Promise<Agent[]> => []),
                findLaneHolder: jest.fn(async (): Promise<Agent | null> => null),
            };
            const collaborators = { upsert: jest.fn(async () => ({})) };
            const service = new TestableService(
                templates as never,
                agents as never,
                agentRepository as never,
                collaborators as never,
                checklists,
            );
            return { service, templates, agents, agentRepository, collaborators };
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

        // A retried call that outlived its wait hands the job over again while
        // the first delivery still works. The second one's creates lose to the
        // first's Agents; its record must not replace the first's finished one.
        it('keeps the finished run of the first delivery when a second one ran beside it', async () => {
            const userId = randomUUID();
            const run = await press(userId);
            const first = worker();
            const second = worker();
            const firstGate = gate();
            const secondGate = gate();
            first.templates.createFromTemplate.mockImplementationOnce(
                async (_userId: string, slug: string, created: { name?: string }) => {
                    await firstGate.pass();
                    return { id: 'agent-first', name: created.name ?? slug };
                },
            );
            second.templates.createFromTemplate.mockImplementation(async () => {
                await secondGate.pass();
                throw new ConflictException('An Agent named "Ada" already exists in this scope.');
            });
            second.agentRepository.findLaneHolder.mockResolvedValue(
                agentOnLane('agent-first', 'coordination', AgentStatus.ACTIVE),
            );

            const firstJob = first.service.execute(jobOf(userId, run));
            await firstGate.reached;
            const secondJob = second.service.execute(jobOf(userId, run));
            await secondGate.reached;
            firstGate.open();
            const finished = await firstJob;
            secondGate.open();
            const secondResult = await secondJob;

            expect(finished.state).toBe('ready');
            expect(secondResult).toEqual(finished);
            expect(second.agentRepository.findLaneHolder).toHaveBeenCalledWith(
                userId,
                'coordination',
            );
            expect(second.agents.resume).not.toHaveBeenCalled();
            expect(second.collaborators.upsert).not.toHaveBeenCalled();
            const row = await checklists.find(userId, null);
            expect(row?.provisioning).toEqual(finished);
        });

        it('stops a delivery still going when the person started a newer run', async () => {
            const userId = randomUUID();
            const oldRun = await press(userId);
            const old = worker();
            const oldGate = gate();
            old.templates.createFromTemplate.mockImplementationOnce(
                async (_userId: string, slug: string, created: { name?: string }) => {
                    await oldGate.pass();
                    return { id: 'agent-old', name: created.name ?? slug };
                },
            );

            const oldJob = old.service.execute(jobOf(userId, oldRun));
            await oldGate.reached;
            await finish(userId, oldRun);
            const newRun = await press(userId);
            oldGate.open();
            const result = await oldJob;

            expect(result).toEqual(newRun);
            expect(old.templates.createFromTemplate).toHaveBeenCalledTimes(1);
            expect(old.agents.resume).toHaveBeenCalledWith(userId, 'agent-old', PERSONAL_SCOPE);
            const row = await checklists.find(userId, null);
            expect(row?.provisioning).toEqual(newRun);
        });

        // The second delivery finds every Agent the first one made and ends
        // first. It leaves them alone as Agents it did not make, so the first
        // delivery must still start them when it stops.
        it('starts the Agents the first delivery made when the second one ended first', async () => {
            const userId = randomUUID();
            const run = await press(userId);
            const first = worker();
            const second = worker();
            const firstGate = gate();
            first.templates.createFromTemplate.mockImplementationOnce(async () => ({
                id: 'agent-ada',
                name: 'Ada',
            }));
            first.templates.createFromTemplate.mockImplementationOnce(async () => {
                await firstGate.pass();
                return { id: 'agent-research', name: 'Research' };
            });
            second.agentRepository.findByUserAndLanes.mockResolvedValue([
                agentOnLane('agent-ada', 'coordination', AgentStatus.DRAFT),
                agentOnLane('agent-research', 'research', AgentStatus.DRAFT),
            ]);

            const firstJob = first.service.execute(jobOf(userId, run));
            await firstGate.reached;
            const secondResult = await second.service.execute(jobOf(userId, run));
            firstGate.open();
            const firstResult = await firstJob;

            expect(secondResult.state).toBe('ready');
            expect(firstResult).toEqual(secondResult);
            expect(second.agents.resume).not.toHaveBeenCalled();
            expect(first.agents.resume).toHaveBeenCalledWith(userId, 'agent-ada', PERSONAL_SCOPE);
            expect(first.agents.resume).toHaveBeenCalledWith(
                userId,
                'agent-research',
                PERSONAL_SCOPE,
            );
            expect(first.agents.update).toHaveBeenCalledWith(
                userId,
                'agent-research',
                { reportsToAgentId: 'agent-ada' },
                PERSONAL_SCOPE,
            );
            const row = await checklists.find(userId, null);
            expect(row?.provisioning).toEqual(secondResult);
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
