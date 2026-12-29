jest.mock('@ever-works/agent/work-metrics', () => ({
    WorkMetricsService: class WorkMetricsService {},
}));
jest.mock('../auth', () => ({
    AuthSessionGuard: class AuthSessionGuard {},
    CurrentUser: () => () => undefined,
}));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { WorkMetricsResponse } from '@ever-works/contracts';
import { WorkMetricsController } from './work-metrics.controller';

describe('WorkMetricsController', () => {
    const WORK_ID = '5b1c0f7e-2d4a-4c55-9a4c-1f2b3c4d5e6f';
    const auth = { userId: 'rosa' } as never;
    const readForWork = jest.fn();
    const controller = new WorkMetricsController({ readForWork } as never);

    it('answers the numbers for the signed-in person', async () => {
        const answer: WorkMetricsResponse = {
            workId: WORK_ID,
            metrics: [{ id: 'agents', state: 'ok', value: 6 }],
            organizationId: null,
        };
        readForWork.mockResolvedValue(answer);

        expect(await controller.getMetrics(auth, WORK_ID)).toBe(answer);
        expect(readForWork).toHaveBeenCalledWith(WORK_ID, 'rosa');
    });

    it.each([
        ['somebody else owns', new ForbiddenException()],
        ['does not exist', new NotFoundException()],
    ])('answers one and the same 404 for a Work that %s', async (_, refusal) => {
        readForWork.mockRejectedValue(refusal);

        const error = await controller.getMetrics(auth, WORK_ID).catch((thrown) => thrown);

        expect(error).toBeInstanceOf(NotFoundException);
        expect(error.getResponse()).toEqual({
            status: 'error',
            code: 'not_found',
            message: `Work ${WORK_ID} not found.`,
        });
    });

    it('does not hide a fault of the server behind a 404', async () => {
        const fault = new Error('database gone');
        readForWork.mockRejectedValue(fault);
        await expect(controller.getMetrics(auth, WORK_ID)).rejects.toBe(fault);
    });
});
