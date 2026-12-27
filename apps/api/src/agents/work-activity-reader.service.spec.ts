jest.mock('@ever-works/agent/activity-log', () => ({
    ActivityLogService: class ActivityLogService {},
}));
jest.mock('@ever-works/agent/services', () => ({
    WorkOwnershipService: class WorkOwnershipService {},
}));

import { ForbiddenException } from '@nestjs/common';
import type { WorkActivityQuery } from '@ever-works/agent/agents';
import { WorkActivityReaderService } from './work-activity-reader.service';

describe('WorkActivityReaderService', () => {
    const ensureCanView = jest.fn();
    const findByWork = jest.fn();
    const reader = new WorkActivityReaderService(
        { ensureCanView } as never,
        { findByWork } as never,
    );
    const query = {
        workId: 'work-1',
        userId: 'person-1',
        actionTypes: ['deployment'],
        since: new Date('2026-12-24T09:00:00Z'),
        limit: 20,
    } as unknown as WorkActivityQuery;

    beforeEach(() => {
        ensureCanView.mockReset().mockResolvedValue({});
        findByWork.mockReset().mockResolvedValue({ activities: [{ id: 'row-1' }], total: 1 });
    });

    it('reads the rows of the Work for a person who may view it', async () => {
        await expect(reader.listWorkActivity(query)).resolves.toEqual([{ id: 'row-1' }]);

        expect(ensureCanView).toHaveBeenCalledWith('work-1', 'person-1');
        expect(findByWork).toHaveBeenCalledWith({
            workId: 'work-1',
            actionType: ['deployment'],
            dateFrom: new Date('2026-12-24T09:00:00Z'),
            limit: 20,
        });
    });

    it('reads nothing for a person who may not', async () => {
        ensureCanView.mockRejectedValue(new ForbiddenException('no'));

        await expect(reader.listWorkActivity(query)).rejects.toThrow(ForbiddenException);
        expect(findByWork).not.toHaveBeenCalled();
    });
});
