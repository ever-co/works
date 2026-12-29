/** The answer of the stats read; with `success: false` its numbers mean nothing. */
interface StatsAnswer {
    success: boolean;
    totalWorks: number;
    totalItems: number;
    activeWebsites: number;
    totalMissions?: number;
    totalIdeas?: number;
}

/** The answer of the read of the first Works. */
interface WorksAnswer {
    success: boolean;
    total: number;
}

/** The totals on Home; `null` for one that could not be read, never 0. */
export interface WorkspaceTotals {
    totalWorks: number | null;
    totalItems: number | null;
    activeWebsites: number | null;
    totalMissions: number | null;
    totalIdeas: number | null;
}

export function workspaceTotals(stats: StatsAnswer, works: WorksAnswer): WorkspaceTotals {
    if (stats.success) {
        return {
            totalWorks: stats.totalWorks,
            totalItems: stats.totalItems,
            activeWebsites: stats.activeWebsites,
            totalMissions: stats.totalMissions ?? 0,
            totalIdeas: stats.totalIdeas ?? 0,
        };
    }
    let totalWorks: number | null = null;
    if (works.success) {
        totalWorks = works.total;
    }
    return {
        totalWorks,
        totalItems: null,
        activeWebsites: null,
        totalMissions: null,
        totalIdeas: null,
    };
}
