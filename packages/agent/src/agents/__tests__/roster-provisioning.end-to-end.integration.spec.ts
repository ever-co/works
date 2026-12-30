import { DataSource, type Repository } from 'typeorm';
import type { RosterLaneKey, RosterProvisionRecord } from '@ever-works/contracts/api';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import type { AgentBudgetRepository } from '../../database/repositories/agent-budget.repository';
import { AgentCollaboratorRepository } from '../../database/repositories/agent-collaborator.repository';
import type { AgentMembershipRepository } from '../../database/repositories/agent-membership.repository';
import { AgentRepository } from '../../database/repositories/agent.repository';
import { OnboardingChecklistRepository } from '../../database/repositories/onboarding-checklist.repository';
import { AgentCollaborator } from '../../entities/agent-collaborator.entity';
import { Agent, AgentStatus } from '../../entities/agent.entity';
import { OnboardingChecklist } from '../../entities/onboarding-checklist.entity';
import { User } from '../../entities/user.entity';
import { SeatLimitExceededError } from '../../subscriptions/billing/seats.service';
import { AgentTemplatesService } from '../agent-templates.service';
import { AgentsService } from '../agents.service';
import { getLaneSpec } from '../roster-blueprints';
import {
    RosterProvisioningService,
    type RosterProvisionInput,
} from '../roster-provisioning.service';
import type { SeatGuard } from '../seat-guard';

/**
 * "Create my agents" from the press to the Agents it leaves behind, on one
 * real database: the claim, the run, the Agent rows, the reporting lines
 * and the coordinator's delegation list. Only the seat count of the plan
 * is a stand-in, so a test can say how many seats are free.
 */
class TestableService extends RosterProvisioningService {
    protected override async sleep(): Promise<void> {}
}

const GENERAL_LANES: RosterLaneKey[] = ['coordination', 'research', 'content', 'market-watch'];

describe.each(agentTestDatabaseEngines())(
    'Roster provisioning end to end ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agentRows: Repository<Agent>;
        let collaboratorRows: Repository<AgentCollaborator>;
        let agentRepository: AgentRepository;
        let checklists: OnboardingChecklistRepository;
        let people = 0;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            agentRows = dataSource.getRepository(Agent);
            collaboratorRows = dataSource.getRepository(AgentCollaborator);
            agentRepository = new AgentRepository(agentRows);
            checklists = new OnboardingChecklistRepository(
                dataSource.getRepository(OnboardingChecklist),
            );
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function person(): Promise<string> {
            people += 1;
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: `roster-owner-${people}`,
                    email: `roster-owner-${people}@example.com`,
                    password: 'x',
                } as Partial<User>),
            );
            return user.id;
        }

        /** A plan with `allowance` seats, counted the way a plan counts them: Agents the person holds. */
        function seatsFor(allowance: number): SeatGuard {
            return {
                resolveBillingOwner: async (userId) => userId,
                assertSeatAvailable: async (ownerUserId) => {
                    const used = await agentRows.count({ where: { userId: ownerUserId } });
                    if (used >= allowance)
                        throw new SeatLimitExceededError(ownerUserId, used, allowance);
                },
            };
        }

        function stack(seats: SeatGuard) {
            const agents = new AgentsService(
                agentRepository,
                {} as AgentMembershipRepository,
                {} as AgentBudgetRepository,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                seats,
            );
            const templates = new AgentTemplatesService(agents);
            const worker = new TestableService(
                templates,
                agents,
                agentRepository,
                new AgentCollaboratorRepository(collaboratorRows),
                checklists,
            );
            return { templates, worker };
        }

        /** The press: claim a run on the stored record, as the controller does, and hand over its job. */
        async function press(
            userId: string,
            laneKeys: readonly RosterLaneKey[],
        ): Promise<RosterProvisionInput> {
            await checklists.ensure(userId, null);
            const stored = await checklists.findStoredProvisioning(userId, null);
            if (!stored) throw new Error('the checklist row is missing');
            const runId = `run-${Date.now()}-${Math.random()}`;
            const queued: RosterProvisionRecord = {
                runId,
                blueprintSlug: 'general',
                state: 'queued',
                startedAt: new Date().toISOString(),
                finishedAt: null,
                lanes: laneKeys.map((laneKey) => ({
                    laneKey,
                    templateSlug: getLaneSpec(laneKey)?.templateSlug ?? '',
                    requestedName: `Marie's ${laneKey}`,
                    outcome: 'pending',
                })),
            };
            const started = await checklists.startProvisioningIfUnchanged(stored, queued);
            if (!started) throw new Error('the press did not start a run');
            return {
                userId,
                tenantId: null,
                organizationId: null,
                runId,
                blueprintSlug: 'general',
                lanes: queued.lanes.map((lane) => ({
                    laneKey: lane.laneKey,
                    name: lane.requestedName,
                })),
            };
        }

        async function agentsOf(userId: string): Promise<Agent[]> {
            return agentRows.find({ where: { userId } });
        }

        function laneOf(agents: readonly Agent[], laneKey: RosterLaneKey): Agent {
            const agent = agents.find((candidate) => candidate.lane === laneKey);
            if (!agent) throw new Error(`no agent holds the ${laneKey} lane`);
            return agent;
        }

        it('creates the chosen agents, active, answering to the coordinator, with no schedule', async () => {
            const marie = await person();
            const { worker } = stack(seatsFor(10));

            const result = await worker.execute(await press(marie, GENERAL_LANES));

            expect(result.state).toBe('ready');
            const made = await agentsOf(marie);
            expect(made.map((agent) => agent.lane).sort()).toEqual([...GENERAL_LANES].sort());
            const coordinator = laneOf(made, 'coordination');
            const specialists = made.filter((agent) => agent.id !== coordinator.id);
            for (const agent of made) {
                expect(agent.status).toBe(AgentStatus.ACTIVE);
                expect(agent.heartbeatCadence ?? null).toBeNull();
            }
            for (const specialist of specialists) {
                expect(specialist.reportsToAgentId).toBe(coordinator.id);
            }
            const delegation = await collaboratorRows.find({ where: { agentId: coordinator.id } });
            const delegates = delegation.map((row) => row.collaboratorAgentId).sort();
            expect(delegates).toEqual(specialists.map((agent) => agent.id).sort());
            const row = await checklists.find(marie, null);
            expect(row?.provisioning).toEqual(result);
        });

        it('with seats for two of four, creates two and marks the rest as out of seats', async () => {
            const marie = await person();
            const { worker } = stack(seatsFor(2));

            const result = await worker.execute(await press(marie, GENERAL_LANES));

            expect(result.state).toBe('partial');
            expect(result.lanes.map((lane) => lane.outcome)).toEqual([
                'created',
                'created',
                'skippedNoSeat',
                'skippedNoSeat',
            ]);
            expect(await agentsOf(marie)).toHaveLength(2);
        });

        it('with no free seat, creates nothing and ends failed', async () => {
            const marie = await person();
            const { worker } = stack(seatsFor(0));

            const result = await worker.execute(await press(marie, GENERAL_LANES));

            expect(result.state).toBe('failed');
            expect(result.lanes.every((lane) => lane.outcome === 'skippedNoSeat')).toBe(true);
            expect(await agentsOf(marie)).toHaveLength(0);
        });

        it('after a lane fails mid-run, a new press creates only the missing agent', async () => {
            const marie = await person();
            const { templates, worker } = stack(seatsFor(10));
            const createFromTemplate = templates.createFromTemplate.bind(templates);
            const failing = jest
                .spyOn(templates, 'createFromTemplate')
                .mockImplementation(async (userId, slug, input, scope) => {
                    if (input?.lane === 'content') throw new Error('the database did not answer');
                    return createFromTemplate(userId, slug, input, scope);
                });

            const first = await worker.execute(await press(marie, GENERAL_LANES));

            expect(first.state).toBe('partial');
            expect(first.lanes.map((lane) => lane.outcome)).toEqual([
                'created',
                'created',
                'failed',
                'created',
            ]);
            const before = await agentsOf(marie);
            expect(before).toHaveLength(3);

            failing.mockRestore();
            const second = await worker.execute(await press(marie, GENERAL_LANES));

            expect(second.state).toBe('ready');
            expect(second.lanes.map((lane) => lane.outcome)).toEqual([
                'reused',
                'reused',
                'created',
                'reused',
            ]);
            const after = await agentsOf(marie);
            expect(after).toHaveLength(4);
            const kept = before.map((agent) => agent.id).sort();
            const stillThere = after
                .filter((agent) => agent.lane !== 'content')
                .map((agent) => agent.id);
            expect(stillThere.sort()).toEqual(kept);
            expect(laneOf(after, 'content').reportsToAgentId).toBe(
                laneOf(after, 'coordination').id,
            );
        });
    },
);
