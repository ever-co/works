import type { PublicStatsConfig } from './public-stats.config';

/** The module's configuration, read from the environment once when the module is created. */
export const PUBLIC_STATS_CONFIG = Symbol('PUBLIC_STATS_CONFIG');
export type PublicStatsRuntimeConfig = PublicStatsConfig;
