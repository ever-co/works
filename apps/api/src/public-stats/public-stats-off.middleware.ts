import { Inject, Injectable, NestMiddleware, NotFoundException } from '@nestjs/common';
import { PUBLIC_STATS_CONFIG, type PublicStatsRuntimeConfig } from './public-stats.tokens';

/**
 * `GET /api/public/stats` answers 404 whenever `EVER_PUBLIC_STATS_ENABLED`
 * does not switch the module on (it is off by default) — even if the module
 * ended up in the graph anyway.
 *
 * Normally it does not: `ApiModule` imports the module only when the switch
 * is on (see `publicStatsModuleImports`). That decision is taken when
 * `ApiModule` is imported, so it depends on the environment being loaded
 * first. This middleware re-reads the switch from the configuration the
 * module reads when it is CREATED (after every `.env` file is loaded), so
 * "off" holds whatever the import order was.
 *
 * Middleware, not a guard: it runs before every global guard, so each caller
 * gets the same 404 an absent route gives, and a switched-off route costs no
 * rate-limit bookkeeping.
 */
@Injectable()
export class PublicStatsOffMiddleware implements NestMiddleware {
    constructor(@Inject(PUBLIC_STATS_CONFIG) private readonly config: PublicStatsRuntimeConfig) {}

    use(
        request: { method?: string; originalUrl?: string; url?: string },
        _response: unknown,
        next: () => void,
    ): void {
        if (this.config.enabled) {
            next();
            return;
        }
        throw new NotFoundException(
            `Cannot ${request.method} ${request.originalUrl ?? request.url}`,
        );
    }
}
