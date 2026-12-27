import { Injectable } from '@nestjs/common';
import { ActivityLogService } from '@ever-works/agent/activity-log';
import type {
    WorkActivityQuery,
    WorkActivityReader,
    WorkActivityRow,
} from '@ever-works/agent/agents';
import { WorkOwnershipService } from '@ever-works/agent/services';

/** The entries of a Work's Activity tab for the `getActivity` tool of its Agents. */
@Injectable()
export class WorkActivityReaderService implements WorkActivityReader {
    constructor(
        private readonly workOwnership: WorkOwnershipService,
        private readonly activityLog: ActivityLogService,
    ) {}

    async listWorkActivity(query: WorkActivityQuery): Promise<WorkActivityRow[]> {
        // `findByWork` returns the rows of every member, so the person is checked first.
        await this.workOwnership.ensureCanView(query.workId, query.userId);
        const { activities } = await this.activityLog.findByWork({
            workId: query.workId,
            actionType: query.actionTypes,
            dateFrom: query.since,
            limit: query.limit,
        });
        return activities;
    }
}
