import { type MiddlewareConsumer, Module, type NestModule, type Type } from '@nestjs/common';
import { AgentRepository, AgentRunRepository, DatabaseModule } from '@ever-works/agent/database';
import { isPublicStatsEnabled, readPublicStatsConfig } from './public-stats.config';
import { PublicStatsController } from './public-stats.controller';
import { PublicStatsOffMiddleware } from './public-stats-off.middleware';
import { PublicStatsService } from './public-stats.service';
import { PUBLIC_STATS_CONFIG } from './public-stats.tokens';

/**
 * Public statistics — `GET /api/public/stats`: live counts of Agents and
 * runs for a public status page to poll, with no authentication.
 *
 * Off by default: this module is imported only with
 * `EVER_PUBLIC_STATS_ENABLED=true` — unset, empty, `false` or anything else
 * and it is not imported at all (see {@link publicStatsModuleImports}), so
 * the route does not exist and a self-hosted installation exposes nothing.
 *
 * Should the module be in the graph although the switch does not turn it on
 * (the import decision runs when `ApiModule` is imported, so it depends on
 * the environment being loaded first), the route still answers 404
 * ({@link PublicStatsOffMiddleware}) and the service refuses before any
 * query, both from the configuration read when the module is created.
 *
 * Separate from the anonymous usage statistics (`instance-stats`): that
 * module SENDS a daily report to Ever Platform; this one sends nothing and
 * only answers whoever asks.
 *
 * `AgentRepository` and `AgentRunRepository` are not in the `DatabaseModule`
 * inventory (the agent-side `AgentsModule` owns them), so they are provided
 * here over the `Agent` / `AgentRun` repositories `DatabaseModule` exports —
 * as the agent-side `ActivityLogModule` and `SubscriptionsModule` do for
 * their read-only aggregations — rather than importing the whole agent
 * runtime for three counts. These instances only ever run the three
 * `…ForPublicStats` reads: no run is created, started or ended through them.
 */
@Module({
    imports: [DatabaseModule],
    controllers: [PublicStatsController],
    providers: [
        { provide: PUBLIC_STATS_CONFIG, useFactory: () => readPublicStatsConfig(process.env) },
        AgentRepository,
        AgentRunRepository,
        PublicStatsOffMiddleware,
        PublicStatsService,
    ],
})
export class PublicStatsModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(PublicStatsOffMiddleware).forRoutes(PublicStatsController);
    }
}

/**
 * What `ApiModule` imports for the public statistics route:
 * `[PublicStatsModule]` when `EVER_PUBLIC_STATS_ENABLED=true`; otherwise — by
 * default, or switched off — NOTHING: no route and no query.
 */
export function publicStatsModuleImports(
    env: Readonly<Record<string, string | undefined>> = process.env,
): Type[] {
    return isPublicStatsEnabled(env) ? [PublicStatsModule] : [];
}
