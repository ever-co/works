import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { WorkKnowledgeCitationRepository } from '../../database/repositories/work-knowledge-citation.repository';
import { WorkKnowledgeDocumentRepository } from '../../database/repositories/work-knowledge-document.repository';
import { WorkKnowledgeTagRepository } from '../../database/repositories/work-knowledge-tag.repository';
import { WorkKnowledgeUploadRepository } from '../../database/repositories/work-knowledge-upload.repository';
import { WorkRepository } from '../../database/repositories/work.repository';
import { MissionWork } from '../../entities/mission-work.entity';
import { Mission, MissionStatus, MissionType } from '../../entities/mission.entity';
import { OrganizationMember } from '../../entities/organization-member.entity';
import { TeamResource } from '../../entities/team-resource.entity';
import { Team } from '../../entities/team.entity';
import { RecordAccessPolicy } from '../../record-visibility/record-access-policy.service';
import { KnowledgeBaseService } from '../knowledge-base.service';
import { OrgMemoryGroupsService, type OrgMemoryGroups } from '../org-memory-groups.service';
import { WorkOwnershipService } from '../work-ownership.service';

const LEAD = '11111111-1111-4111-8111-111111111111';
const COLLEAGUE = '22222222-2222-4222-8222-222222222222';
const TENANT = '99999999-9999-4999-8999-999999999999';
const ORG = '55555555-5555-4555-8555-555555555555';
const OTHER_ORG = '66666666-6666-4666-8666-666666666666';
const LARGE_ORG = '77777777-7777-4777-8777-777777777777';
const SITE = '44444444-4444-4444-8444-444444444441';
const BLOG = '44444444-4444-4444-8444-444444444442';
const SHOP = '44444444-4444-4444-8444-444444444443';
const FOREIGN_WORK = '44444444-4444-4444-8444-444444444449';

const ACCESS_ENTITIES = [
    'OrganizationMember',
    'Organization',
    'Tenant',
    'TeamMember',
    'Team',
    'WorkMember',
    'Work',
    'TaskAssignee',
    'TaskApprover',
    'TaskReviewer',
    'TaskWatcher',
    'Task',
    'Goal',
    'Mission',
    'WorkProposal',
    'Agent',
];

describe('OrgMemoryGroupsService', () => {
    let dataSource: DataSource;
    let service: OrgMemoryGroupsService;

    async function addMission(title: string, over: Partial<Mission>, workIds: string[]) {
        const missions = dataSource.getRepository(Mission);
        const mission = await missions.save(
            missions.create({
                userId: COLLEAGUE,
                tenantId: TENANT,
                organizationId: ORG,
                title,
                description: title,
                type: MissionType.ONE_SHOT,
                status: MissionStatus.ACTIVE,
                visibilityExplicit: true,
                ...over,
            }),
        );
        const links = dataSource.getRepository(MissionWork);
        for (const workId of workIds) {
            await links.save(
                links.create({
                    missionId: mission.id,
                    workId,
                    userId: mission.userId,
                    relation: 'improves',
                }),
            );
        }
    }

    async function addTeam(name: string, organizationId: string, workIds: string[]) {
        const teams = dataSource.getRepository(Team);
        const slug = name.toLowerCase();
        const team = await teams.save(
            teams.create({ userId: LEAD, tenantId: TENANT, organizationId, name, slug }),
        );
        const resources = dataSource.getRepository(TeamResource);
        for (const resourceId of workIds) {
            await resources.save(
                resources.create({
                    teamId: team.id,
                    resourceType: 'work',
                    resourceId,
                    createdAt: new Date('2026-01-01T00:00:00.000Z'),
                }),
            );
        }
    }

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        const access = new RecordAccessPolicy(
            ...(ACCESS_ENTITIES.map((name) =>
                dataSource.getRepository(name),
            ) as ConstructorParameters<typeof RecordAccessPolicy>),
        );
        service = new OrgMemoryGroupsService(
            access,
            dataSource.getRepository(MissionWork),
            dataSource.getRepository(Team),
            dataSource.getRepository(TeamResource),
        );
        const roster = dataSource.getRepository(OrganizationMember);
        await roster.save(
            roster.create({
                organizationId: ORG,
                tenantId: TENANT,
                userId: LEAD,
                joinedAt: new Date('2026-01-01T00:00:00.000Z'),
            }),
        );
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('names the Missions a person may read and the Teams of the organization', async () => {
        await addMission('Spring launch', { visibility: 'organization' }, [SITE, BLOG]);
        await addMission('Private plan', { visibility: 'private' }, [SHOP]);
        await addMission('No Works yet', { visibility: 'organization' }, []);
        await addMission('Elsewhere', { userId: LEAD, organizationId: OTHER_ORG }, [FOREIGN_WORK]);
        await addTeam('Growth', ORG, [SHOP]);
        await addTeam('Foreign', OTHER_ORG, [FOREIGN_WORK]);

        const groups = await service.forOrganization(LEAD, {
            tenantId: TENANT,
            organizationId: ORG,
        });

        expect(groups.missions.map((mission) => mission.label)).toEqual(['Spring launch']);
        expect(groups.missions[0].workIds.sort()).toEqual([SITE, BLOG]);
        expect(groups.teams.map((team) => team.label)).toEqual(['Growth']);
        expect(groups.teams[0].workIds).toEqual([SHOP]);
    });

    it('leaves no Mission of a large organization out', async () => {
        const missions = dataSource.getRepository(Mission);
        const saved = await missions.save(
            Array.from({ length: 501 }, (_, index) =>
                missions.create({
                    userId: LEAD,
                    tenantId: TENANT,
                    organizationId: LARGE_ORG,
                    title: `Mission ${index}`,
                    description: 'One of many',
                    type: MissionType.ONE_SHOT,
                    status: MissionStatus.ACTIVE,
                }),
            ),
            { chunk: 100 },
        );
        const links = dataSource.getRepository(MissionWork);
        await links.save(
            saved.map(({ id }) =>
                links.create({ missionId: id, workId: SITE, userId: LEAD, relation: 'improves' }),
            ),
            { chunk: 100 },
        );

        const groups = await service.forOrganization(LEAD, {
            tenantId: TENANT,
            organizationId: LARGE_ORG,
        });

        expect(groups.missions).toHaveLength(501);
    });
});

describe('KnowledgeBaseService.aggregateOrgMemory by Mission and Team', () => {
    const groups: OrgMemoryGroups = {
        missions: [
            { id: 'spring', label: 'Spring launch', workIds: [SITE, BLOG, FOREIGN_WORK] },
            { id: 'quiet', label: 'Quiet Mission', workIds: [FOREIGN_WORK] },
        ],
        teams: [{ id: 'growth', label: 'Growth', workIds: [BLOG, SHOP] }],
    };
    const documents = {
        listForOrgAggregate: jest.fn(),
        facetsForOrgAggregate: jest.fn(),
        countForOrgScope: jest.fn(),
    };
    const ownership = { viewableWorkIds: jest.fn(async () => new Set([SITE])) };
    let kb: KnowledgeBaseService;

    beforeEach(async () => {
        documents.listForOrgAggregate.mockReset().mockResolvedValue({ items: [], total: 0 });
        documents.countForOrgScope.mockReset().mockResolvedValue(9);
        documents.facetsForOrgAggregate.mockReset().mockResolvedValue({
            types: [],
            statuses: [],
            sources: [],
            works: [
                { value: SITE, count: 4 },
                { value: BLOG, count: 2 },
                { value: SHOP, count: 3 },
            ],
        });
        const works = [SITE, BLOG, SHOP].map((id) => ({ id, name: id }));
        const module = await Test.createTestingModule({
            providers: [
                KnowledgeBaseService,
                { provide: WorkKnowledgeDocumentRepository, useValue: documents },
                { provide: WorkKnowledgeUploadRepository, useValue: {} },
                { provide: WorkKnowledgeTagRepository, useValue: {} },
                { provide: WorkKnowledgeCitationRepository, useValue: {} },
                { provide: WorkOwnershipService, useValue: ownership },
                {
                    provide: WorkRepository,
                    useValue: { findIdNamesByOrganization: async () => works },
                },
            ],
        }).compile();
        kb = module.get(KnowledgeBaseService);
    });

    const listedScope = () => documents.listForOrgAggregate.mock.calls[0][0];

    it('lists the documents of the Works that are in the Mission and in the Team', async () => {
        const result = await kb.aggregateOrgMemory(ORG, {
            groups,
            missionIds: ['spring'],
            teamIds: ['growth'],
        });

        expect(listedScope()).toMatchObject({ workIds: [BLOG], organizationId: undefined });
        expect(result.facets.missions).toEqual([
            { value: 'spring', label: 'Spring launch', count: 6 },
        ]);
        expect(result.facets.teams).toEqual([{ value: 'growth', label: 'Growth', count: 5 }]);
    });

    it('gives nothing for a Mission the person cannot see', async () => {
        const result = await kb.aggregateOrgMemory(ORG, { groups, missionIds: ['foreign'] });

        expect(result.documents).toEqual([]);
        expect(documents.listForOrgAggregate).not.toHaveBeenCalled();
    });

    it('says which documents of a Work the reader may open', async () => {
        const row = { status: 'active', source: 'user', updatedAt: new Date() };
        const items = [
            { ...row, id: 'open', workId: SITE },
            { ...row, id: 'closed', workId: BLOG },
            { ...row, id: 'company', workId: null },
        ];
        documents.listForOrgAggregate.mockResolvedValue({ items, total: 3 });

        const forReader = await kb.aggregateOrgMemory(ORG, { readerId: 'user-1' });
        expect(forReader.documents.map((doc) => doc.canOpen)).toEqual([true, false, undefined]);
        expect(ownership.viewableWorkIds).toHaveBeenCalledWith([SITE, BLOG, SHOP], 'user-1');

        ownership.viewableWorkIds.mockClear();
        const forNobody = await kb.aggregateOrgMemory(ORG);
        expect(forNobody.documents.map((doc) => doc.canOpen)).toEqual(Array(3).fill(undefined));
        expect(ownership.viewableWorkIds).not.toHaveBeenCalled();
    });

    it('keeps the whole feed when nothing is chosen', async () => {
        await kb.aggregateOrgMemory(ORG, { groups });

        expect(listedScope()).toMatchObject({
            workIds: [SITE, BLOG, SHOP],
            organizationId: ORG,
        });
    });
});
