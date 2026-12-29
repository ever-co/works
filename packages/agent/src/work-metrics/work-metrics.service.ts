import { Injectable, Logger } from '@nestjs/common';
import {
    getWorkCapabilities,
    isServerWorkMetricId,
    type ServerWorkMetricId,
    type WorkMetricValue,
    type WorkMetricsResponse,
} from '@ever-works/contracts';
import { OrganizationRepository } from '../database/repositories/organization.repository';
import { WorkMemberRepository } from '../database/repositories/work-member.repository';
import { WorkRepository } from '../database/repositories/work.repository';
import type { Work } from '../entities/work.entity';
import { WorkOwnershipService } from '../services/work-ownership.service';
import { WorkMetricsReaderService } from './work-metrics-reader.service';

/** The person who creates a Work leads it without a row in its member list. */
const CREATOR = 1;

type OrganizationLookup = Promise<string | null>;

/**
 * The numbers on the tiles of one Work that the platform counts from its own tables.
 *
 * One number that can't be read costs its own tile only: it comes back as `error`, never as `0`.
 */
@Injectable()
export class WorkMetricsService {
    private readonly logger = new Logger(WorkMetricsService.name);

    constructor(
        private readonly ownership: WorkOwnershipService,
        private readonly reader: WorkMetricsReaderService,
        private readonly members: WorkMemberRepository,
        private readonly works: WorkRepository,
        private readonly organizations: OrganizationRepository,
    ) {}

    /** Refuses like reading the Work itself: 404 when it is missing, 403 without access to it. */
    async readForWork(workId: string, userId: string): Promise<WorkMetricsResponse> {
        const { work } = await this.ownership.ensureCanView(workId, userId);
        const ids = getWorkCapabilities(work.kind).metrics.filter(isServerWorkMetricId);
        const organization = this.findOrganizationOf(work, ids);

        const metrics = await Promise.all(
            ids.map((id) => this.readOrReportFailure(id, work, userId, organization)),
        );
        const organizationId = await organization.catch(() => null);
        return { workId: work.id, metrics, organizationId };
    }

    private async findOrganizationOf(
        work: Work,
        ids: readonly ServerWorkMetricId[],
    ): OrganizationLookup {
        if (!ids.includes('works-owned')) return null;
        const organization = await this.organizations.findByLinkedWorkId(work.id);
        return organization?.id ?? null;
    }

    private async readOrReportFailure(
        id: ServerWorkMetricId,
        work: Work,
        userId: string,
        organization: OrganizationLookup,
    ): Promise<WorkMetricValue> {
        try {
            return await this.readMetric(id, work, userId, organization);
        } catch (error) {
            const cause = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Could not read ${id} of Work ${work.id}: ${cause}`);
            return { id, state: 'error', reason: 'readFailed' };
        }
    }

    private async readMetric(
        id: ServerWorkMetricId,
        work: Work,
        userId: string,
        organization: OrganizationLookup,
    ): Promise<WorkMetricValue> {
        switch (id) {
            case 'agents':
            case 'open-tasks': {
                const sample = await this.reader.read(id, work);
                return { id, state: 'ok', value: sample.value };
            }
            case 'team-members': {
                const others = await this.members.countMembers(work.id);
                return { id, state: 'ok', value: CREATOR + others };
            }
            case 'works-owned':
                return this.readWorksOwned(userId, await organization);
            case 'registered-users':
                return { id, state: 'not_configured', reason: 'keptBySite' };
        }
    }

    /**
     * The Works of the Organization this person may open, which is what the Works list shows them.
     * Somebody invited to the company Work alone must not learn how many others there are.
     */
    private async readWorksOwned(
        userId: string,
        organizationId: string | null,
    ): Promise<WorkMetricValue> {
        if (!organizationId) {
            return { id: 'works-owned', state: 'not_configured', reason: 'organizationMissing' };
        }
        const memberWorkIds = await this.members.getAccessibleWorkIds(userId);
        const value = await this.works.countAllAccessible({
            userId,
            memberWorkIds,
            organizationId,
        });
        return { id: 'works-owned', state: 'ok', value };
    }
}
