// The real barrel would load the whole billing runtime. The filter needs only the class.
jest.mock('@ever-works/agent/subscriptions', () => ({
    SeatLimitExceededError: class SeatLimitExceededError extends Error {
        constructor(
            public readonly ownerUserId: string,
            public readonly used: number,
            public readonly allowance: number,
        ) {
            super(`Seat limit reached: ${used} of ${allowance} seats in use.`);
            this.name = 'SeatLimitExceededError';
        }
    },
}));

import type { ArgumentsHost } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { SeatLimitExceededError } from '@ever-works/agent/subscriptions';
import { SeatLimitExceptionFilter } from './seat-limit.filter';

const OWNER_ID = '11111111-2222-3333-4444-555555555555';

describe('SeatLimitExceptionFilter', () => {
    const reply = jest.fn();

    beforeEach(() => {
        reply.mockClear();
        const httpAdapterHost = { httpAdapter: { reply } } as unknown as HttpAdapterHost;
        const host = {
            switchToHttp: () => ({ getRequest: () => ({}), getResponse: () => ({}) }),
        } as unknown as ArgumentsHost;
        const refusal = new SeatLimitExceededError(OWNER_ID, 15, 15);
        new SeatLimitExceptionFilter(httpAdapterHost).catch(refusal, host);
    });

    it('answers 402 with the name and the counts that clients read', () => {
        const [, body, status] = reply.mock.calls[0];
        expect(status).toBe(402);
        expect(body).toMatchObject({
            statusCode: 402,
            error: 'SeatLimitExceeded',
            used: 15,
            allowance: 15,
        });
    });

    it('names a way out that also exists on the free plan, where no seat can be added', () => {
        const [, body] = reply.mock.calls[0];
        expect(body.message).toContain('Get more seats in /settings/billing');
    });

    it('does not say whose plan is full', () => {
        const [, body] = reply.mock.calls[0];
        expect(JSON.stringify(body)).not.toContain(OWNER_ID);
    });
});
