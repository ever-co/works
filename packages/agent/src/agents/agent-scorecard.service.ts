import { Injectable, Logger, Optional } from '@nestjs/common';
import { AgentRepository } from '../database/repositories/agent.repository';
import { UserNotificationPreferenceRepository } from '../database/repositories/user-notification-preference.repository';
import { resolveHomeTimezone } from '../home/home-window';
import { hasCountedMetrics, withScorecardCounts } from './scorecard-counts';
import type { AgentDto } from './types';

/**
 * Fills in the counted numbers of Agent scorecards before an answer leaves the
 * API. Provided by the API's AgentsModule, which has both repositories.
 */
@Injectable()
export class AgentScorecardService {
    private readonly logger = new Logger(AgentScorecardService.name);

    constructor(
        private readonly agents: AgentRepository,
        @Optional() private readonly preferences?: UserNotificationPreferenceRepository,
    ) {}

    /**
     * The same Agents, with every counted metric counted for the current week,
     * month or quarter of the person who reads. Costs nothing for Agents
     * without such a metric.
     */
    async withCounts(
        userId: string,
        agents: AgentDto[],
        browserTimezone?: string | null,
    ): Promise<AgentDto[]> {
        if (!hasCountedMetrics(agents)) return agents;
        const profileTimezone = await this.profileTimezone(userId);
        const { timezone } = resolveHomeTimezone(null, profileTimezone, browserTimezone);
        return withScorecardCounts(
            agents,
            (source, agentIds, window) => this.agents.countForScorecards(source, agentIds, window),
            {
                timezone,
                onReadError: (source, error) => {
                    const reason = error instanceof Error ? error.message : String(error);
                    this.logger.warn(`Could not count ${source} for Agent scorecards: ${reason}`);
                },
            },
        );
    }

    private async profileTimezone(userId: string): Promise<string | null> {
        try {
            const preference = await this.preferences?.findByUser(userId);
            return preference?.timezone ?? null;
        } catch {
            return null;
        }
    }
}
