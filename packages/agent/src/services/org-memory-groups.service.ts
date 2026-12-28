import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import type { OwnershipScope } from '../database/ownership-scope';
import type { Mission } from '../entities/mission.entity';
import { MissionWork } from '../entities/mission-work.entity';
import { TeamResource } from '../entities/team-resource.entity';
import { Team } from '../entities/team.entity';
import { RecordAccessPolicy } from '../record-visibility/record-access-policy.service';

/** One Mission or Team, with the Works that belong to it. */
export interface OrgMemoryGroup {
    id: string;
    label: string;
    workIds: string[];
}

export interface OrgMemoryGroups {
    missions: OrgMemoryGroup[];
    teams: OrgMemoryGroup[];
}

const MAX_MISSIONS = 500;

interface WorkLink {
    groupId: string;
    workId: string;
}

function withWorks(
    groups: ReadonlyArray<{ id: string; label: string }>,
    links: readonly WorkLink[],
): OrgMemoryGroup[] {
    const worksByGroup = new Map<string, Set<string>>();
    for (const link of links) {
        const works = worksByGroup.get(link.groupId) ?? new Set<string>();
        works.add(link.workId);
        worksByGroup.set(link.groupId, works);
    }
    return groups
        .filter((group) => worksByGroup.has(group.id))
        .map((group) => ({ ...group, workIds: [...worksByGroup.get(group.id)] }));
}

/**
 * The Missions and Teams the Memory page can be narrowed to. Only Missions this
 * person may read are listed, so a private Mission of a colleague is never named.
 */
@Injectable()
export class OrgMemoryGroupsService {
    constructor(
        private readonly access: RecordAccessPolicy,
        @InjectRepository(MissionWork)
        private readonly missionWorks: Repository<MissionWork>,
        @InjectRepository(Team)
        private readonly teams: Repository<Team>,
        @InjectRepository(TeamResource)
        private readonly teamResources: Repository<TeamResource>,
    ) {}

    async forOrganization(userId: string, scope: OwnershipScope): Promise<OrgMemoryGroups> {
        const [missions, teams] = await Promise.all([
            this.readableMissions(userId, scope),
            this.teamsOf(scope.organizationId),
        ]);
        return { missions, teams };
    }

    private async readableMissions(
        userId: string,
        scope: OwnershipScope,
    ): Promise<OrgMemoryGroup[]> {
        const { rows } = await this.access.listVisible<Mission>({
            aggregate: 'mission',
            userId,
            scope,
            view: 'organization',
            take: MAX_MISSIONS,
            refine: (query, alias) => {
                const links = query
                    .subQuery()
                    .select('memory_mw.missionId')
                    .from(MissionWork, 'memory_mw')
                    .getQuery();
                query.andWhere(`${alias}.id IN ${links}`);
            },
        });
        if (rows.length === 0) return [];

        const links = await this.missionWorks.find({
            where: { missionId: In(rows.map((mission) => mission.id)) },
            select: { id: true, missionId: true, workId: true },
        });
        return withWorks(
            rows.map((mission) => ({ id: mission.id, label: mission.title })),
            links.map((link) => ({ groupId: link.missionId, workId: link.workId })),
        );
    }

    private async teamsOf(organizationId: string | null): Promise<OrgMemoryGroup[]> {
        if (!organizationId) return [];
        const teams = await this.teams.find({
            where: { organizationId },
            select: { id: true, name: true },
            order: { name: 'ASC' },
        });
        if (teams.length === 0) return [];

        const links = await this.teamResources.find({
            where: { resourceType: 'work', teamId: In(teams.map((team) => team.id)) },
            select: { id: true, teamId: true, resourceId: true },
        });
        return withWorks(
            teams.map((team) => ({ id: team.id, label: team.name })),
            links.map((link) => ({ groupId: link.teamId, workId: link.resourceId })),
        );
    }
}
