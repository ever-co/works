import { Controller, Get, Header, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { PublicStatsResponseDto } from './dto/public-stats.dto';
import { PublicStatsService } from './public-stats.service';

// Tight CSP for a JSON-only endpoint — mirrors HealthController, which pins
// that every API surface declares one explicitly.
const API_JSON_CSP =
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** A good answer may be reused for two seconds — as fresh as the running counts are anyway. */
export const PUBLIC_STATS_CACHE_CONTROL = 'public, max-age=2';

/**
 * Public statistics — one unauthenticated, read-only route for a public
 * status page to poll every few seconds:
 *
 *   GET /api/public/stats   how many Agents exist and are running, and how
 *                           many runs are running, have started and have
 *                           finished: for the whole installation (`all`)
 *                           and for the operator's own Organizations (`own`)
 *
 * OFF by default: the module is loaded only with
 * `EVER_PUBLIC_STATS_ENABLED=true`, so a self-hosted installation answers 404
 * here and exposes nothing.
 *
 * Counts only — never an id, a name, an Organization, a tenant or any text
 * (see `PublicStatsService`). Nothing is pushed anywhere: the caller polls.
 *
 * The route stays under the global rate limiter: it has no `@SkipThrottle()`
 * and no limit of its own, because a request served from memory costs no
 * query.
 */
@ApiTags('Public statistics')
@Controller('api/public/stats')
export class PublicStatsController {
    constructor(private readonly stats: PublicStatsService) {}

    @Public()
    @Get()
    @Header('Content-Security-Policy', API_JSON_CSP)
    @ApiOperation({
        summary: 'Live counts of Agents and runs (no authentication).',
        description:
            'How many Agents exist and how many are running right now, and how many runs are ' +
            'running, have ever started and have finished: for the whole installation (`all`) ' +
            'and, when the operator lists their own Organizations in ' +
            '`EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS`, for those only (`own`). Counts only. ' +
            'The running counts are at most 2 seconds old and the other three at most a minute; ' +
            'a good answer carries `Cache-Control: public, max-age=2`. ' +
            'Off unless `EVER_PUBLIC_STATS_ENABLED=true`: the route then answers 404.',
    })
    @ApiResponse({ status: 200, type: PublicStatsResponseDto })
    @ApiResponse({ status: 404, description: 'Public statistics are switched off (the default)' })
    @ApiResponse({ status: 429, description: 'Too many requests' })
    @ApiResponse({
        status: 503,
        description: 'The counts cannot be read right now and none were read before',
    })
    async getStats(
        @Res({ passthrough: true }) response: { setHeader(name: string, value: string): void },
    ): Promise<PublicStatsResponseDto> {
        const body = await this.stats.getStats();
        // Set here, after the counts are in hand, and not with `@Header()`: Nest
        // writes decorator headers before the handler runs, so a 503 (or a 404)
        // would go out marked as publicly cacheable.
        response.setHeader('Cache-Control', PUBLIC_STATS_CACHE_CONTROL);
        return body;
    }
}
