import { randomUUID } from 'node:crypto';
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
import { AgentTemplatesService } from '../agent-templates.service';
import { AgentsService } from '../agents.service';
import { getLaneSpec } from '../roster-blueprints';
import {
    RosterProvisioningService,
    type RosterProvisionInput,
} from '../roster-provisioning.service';

/**
 * "Create my agents" over lanes the person already fills, on one real
 * database with the lane index of migration `1791200000000-AddAgentLane`:
 * one Agent per lane for each person, in all their workspaces, archived
 * ones included. Each lane says which Agent holds it, instead of "Couldn't
 * find a free name".
 */
class TestableService extends RosterProvisioningService {
    protected override async sleep(): Promise<void> {}
}

const GENERAL_LANES: RosterLaneKey[] = ['coordination', 'research', 'content', 'market-watch'];

describe.each(agentTestDatabaseEngines())(
    'Roster provisioning over lanes already filled ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agentRows: Repository<Agent>;
        let agentRepository: AgentRepository;
        let checklists: OnboardingChecklistRepository;
        let worker: TestableService;
        let people = 0;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            await dataSource.query(
                'CREATE UNIQUE INDEX IF NOT EXISTS "uq_agents_user_lane" ' +
                    'ON "agents" ("userId", "lane") WHERE "lane" IS NOT NULL',
            );
            agentRows = dataSource.getRepository(Agent);
            agentRepository = new AgentRepository(agentRows);
            checklists = new OnboardingChecklistRepository(
                dataSource.getRepository(OnboardingChecklist),
            );
            const agents = new AgentsService(
                agentRepository,
                {} as AgentMembershipRepository,
                {} as AgentBudgetRepository,
            );
            worker = new TestableService(
                new AgentTemplatesService(agents),
                agents,
                agentRepository,
                new AgentCollaboratorRepository(dataSource.getRepository(AgentCollaborator)),
                checklists,
            );
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function person(): Promise<string> {
            people += 1;
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: `lane-held-${people}`,
                    email: `lane-held-${people}@example.com`,
                    password: 'x',
                } as Partial<User>),
            );
            return user.id;
        }

        /** The press in one workspace: claim a run on its stored record, as the controller does. */
        async function press(
            userId: string,
            organizationId: string | null,
        ): Promise<RosterProvisionInput> {
            await checklists.ensure(userId, organizationId);
            const stored = await checklists.findStoredProvisioning(userId, organizationId);
            if (!stored) throw new Error('the checklist row is missing');
            const runId = randomUUID();
            const queued: RosterProvisionRecord = {
                runId,
                blueprintSlug: 'general',
                state: 'queued',
                startedAt: new Date().toISOString(),
                finishedAt: null,
                lanes: GENERAL_LANES.map((laneKey) => ({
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
                organizationId,
                runId,
                blueprintSlug: 'general',
                lanes: queued.lanes.map((lane) => ({
                    laneKey: lane.laneKey,
                    name: lane.requestedName,
                })),
            };
        }

        async function personalRoster(userId: string): Promise<Agent[]> {
            const first = await worker.execute(await press(userId, null));
            expect(first.state).toBe('ready');
            return agentRows.find({ where: { userId } });
        }

        function laneOf(agents: readonly Agent[], laneKey: RosterLaneKey): Agent {
            const agent = agents.find((candidate) => candidate.lane === laneKey);
            if (!agent) throw new Error(`no agent holds the ${laneKey} lane`);
            return agent;
        }

        it('pressed in an Organization, names each Agent of the personal workspace', async () => {
            const marie = await person();
            const personal = await personalRoster(marie);

            const result = await worker.execute(await press(marie, randomUUID()));

            expect(result.state).toBe('failed');
            for (const lane of result.lanes) {
                const holder = laneOf(personal, lane.laneKey);
                expect(lane.outcome).toBe('failed');
                expect(lane.failureReason).toBe('filledInOtherWorkspace');
                expect(lane.filledBy).toEqual({
                    agentId: holder.id,
                    name: holder.name,
                    organizationId: null,
                });
            }
            expect(await agentRows.count({ where: { userId: marie } })).toBe(personal.length);
        });

        it('names the archived Agent that keeps its lane', async () => {
            const marie = await person();
            const personal = await personalRoster(marie);
            const research = laneOf(personal, 'research');
            await agentRows.update(research.id, { status: AgentStatus.ARCHIVED });

            const result = await worker.execute(await press(marie, null));

            expect(result.state).toBe('partial');
            const lane = result.lanes.find((candidate) => candidate.laneKey === 'research');
            expect(lane?.failureReason).toBe('filledByArchivedAgent');
            expect(lane?.filledBy).toEqual({
                agentId: research.id,
                name: research.name,
                organizationId: null,
            });
        });

        it('counts a lane filled by a run beside this one, in the same workspace, as done', async () => {
            const marie = await person();
            const personal = await personalRoster(marie);
            // This run read the held lanes before the run beside it wrote them.
            jest.spyOn(agentRepository, 'findByUserAndLanes').mockResolvedValue([]);

            const result = await worker.execute(await press(marie, null));

            expect(result.state).toBe('ready');
            for (const lane of result.lanes) {
                expect(lane.outcome).toBe('reused');
                expect(lane.agentId).toBe(laneOf(personal, lane.laneKey).id);
            }
            expect(await agentRows.count({ where: { userId: marie } })).toBe(personal.length);
        });
    },
);
