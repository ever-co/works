// Public statistics — unit spec for `GET /api/public/stats`.
//
// Focus: the route is exactly `/api/public/stats`, public (no session), is
// NOT exempt from the rate limiter, marks only a good answer as cacheable,
// and adds nothing to what the service answers.
//
// The agent barrel is stubbed so the spec never drags the entity graph in.
jest.mock('@ever-works/agent/database', () => ({
    AgentRepository: class AgentRepository {},
    AgentRunRepository: class AgentRunRepository {},
}));

import { NotFoundException, RequestMethod, ServiceUnavailableException } from '@nestjs/common';
import {
    GUARDS_METADATA,
    HEADERS_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
} from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import type { PublicStatsResponseDto } from './dto/public-stats.dto';
import { PublicStatsController } from './public-stats.controller';

const BODY: PublicStatsResponseDto = {
    computedAt: '2026-12-08T10:30:00.000Z',
    all: {
        agents: 1234,
        agentsRunning: 5,
        runsRunning: 7,
        runsStarted: 98765,
        runsFinished: 98700,
    },
    own: { agents: 12, agentsRunning: 2, runsRunning: 2, runsStarted: 4321, runsFinished: 4300 },
};

describe('PublicStatsController', () => {
    let stats: { getStats: jest.Mock };
    let response: { setHeader: jest.Mock };
    let controller: PublicStatsController;

    beforeEach(() => {
        stats = { getStats: jest.fn().mockResolvedValue(BODY) };
        response = { setHeader: jest.fn() };
        controller = new PublicStatsController(stats as never);
    });

    describe('route declaration', () => {
        const prototype = PublicStatsController.prototype as unknown as Record<string, object>;
        const handlers = Object.getOwnPropertyNames(prototype).filter(
            (name) => name !== 'constructor',
        );

        it('serves one route: GET /api/public/stats', () => {
            expect(handlers).toEqual(['getStats']);
            const base = Reflect.getMetadata(PATH_METADATA, PublicStatsController) as string;
            const path = Reflect.getMetadata(PATH_METADATA, prototype.getStats) as string;
            expect(`/${[base, path].join('/')}`.replace(/\/+$/, '')).toBe('/api/public/stats');
            expect(Reflect.getMetadata(METHOD_METADATA, prototype.getStats)).toBe(
                RequestMethod.GET,
            );
        });

        it('needs no session and no guard of its own', () => {
            expect(Reflect.getMetadata(IS_PUBLIC_KEY, prototype.getStats)).toBe(true);
            expect(Reflect.getMetadata(GUARDS_METADATA, PublicStatsController)).toBeUndefined();
            expect(Reflect.getMetadata(GUARDS_METADATA, prototype.getStats)).toBeUndefined();
        });

        it('declares a CSP, and no cache header that would also go out on an error', () => {
            // Nest writes `@Header()` values before the handler runs, so a 503
            // would carry them too: Cache-Control is set by the handler instead.
            const headers = Reflect.getMetadata(HEADERS_METADATA, prototype.getStats) as Array<{
                name: string;
                value: string;
            }>;
            expect(headers.map((header) => header.name)).toEqual(['Content-Security-Policy']);
        });

        it('stays under the rate limiter: no throttler metadata on the class or the route', () => {
            // `@SkipThrottle()` and `@Throttle()` both write `THROTTLER:*` keys.
            for (const target of [PublicStatsController, prototype.getStats]) {
                const keys = Reflect.getMetadataKeys(target).map(String);
                expect(keys.filter((key) => key.startsWith('THROTTLER:'))).toEqual([]);
            }
        });
    });

    it('answers exactly what the service answers, cacheable for two seconds', async () => {
        await expect(controller.getStats(response)).resolves.toBe(BODY);

        expect(stats.getStats).toHaveBeenCalledTimes(1);
        expect(stats.getStats).toHaveBeenCalledWith();
        expect(response.setHeader.mock.calls).toEqual([['Cache-Control', 'public, max-age=2']]);
    });

    it('lets the 404 of a switched-off route through, not marked cacheable', async () => {
        stats.getStats.mockRejectedValue(new NotFoundException('Cannot GET /api/public/stats'));

        await expect(controller.getStats(response)).rejects.toMatchObject({ status: 404 });
        expect(response.setHeader).not.toHaveBeenCalled();
    });

    it('lets the 503 of an unreadable database through, not marked cacheable', async () => {
        stats.getStats.mockRejectedValue(new ServiceUnavailableException());

        await expect(controller.getStats(response)).rejects.toMatchObject({ status: 503 });
        expect(response.setHeader).not.toHaveBeenCalled();
    });
});
