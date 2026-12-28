import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { UserNotificationPreferenceRepository } from '../../database/repositories/user-notification-preference.repository';
import type { AgentScorecardMetric } from '../../entities/agent.entity';
import { AgentScorecardService } from '../agent-scorecard.service';
import type { AgentDto } from '../types';

const RUNS: AgentScorecardMetric = {
    key: 'runs',
    label: 'Runs completed',
    target: 20,
    current: null,
    period: 'monthly',
    countedFrom: 'runs-completed',
};

function agentWith(scorecard: AgentScorecardMetric[] | null): AgentDto {
    return { id: 'agent-1', scorecard } as unknown as AgentDto;
}

function build(profileTimezone: string | null) {
    const countForScorecards = jest.fn(async () => new Map([['agent-1', 3]]));
    const findByUser = jest.fn(async () => ({ timezone: profileTimezone }));
    const service = new AgentScorecardService(
        { countForScorecards } as unknown as AgentRepository,
        { findByUser } as unknown as UserNotificationPreferenceRepository,
    );
    const hourOfStart = () => {
        const [, , window] = countForScorecards.mock.calls[0] as unknown as [
            string,
            string[],
            { from: Date },
        ];
        return window.from.getUTCHours();
    };
    return { service, countForScorecards, findByUser, hourOfStart };
}

describe('AgentScorecardService', () => {
    it.each([
        ['the zone of the profile', 'Asia/Tokyo', 'America/Lima', 15],
        ['the zone of the browser without one', null, 'America/Lima', 5],
        ['UTC when nothing is known', null, 'Mars/Olympus', 0],
    ])('begins the month in %s', async (_case, profile, browser, hour) => {
        const { service, hourOfStart } = build(profile);
        const [agent] = await service.withCounts('user-1', [agentWith([RUNS])], browser);
        expect(agent.scorecard).toEqual([{ ...RUNS, current: 3 }]);
        expect(hourOfStart()).toBe(hour);
    });

    it('asks the database nothing for an Agent whose numbers are typed', async () => {
        const { service, countForScorecards, findByUser } = build('Asia/Tokyo');
        const agents = [agentWith([{ ...RUNS, current: 5, countedFrom: null }]), agentWith(null)];
        await expect(service.withCounts('user-1', agents)).resolves.toBe(agents);
        expect(countForScorecards).not.toHaveBeenCalled();
        expect(findByUser).not.toHaveBeenCalled();
    });
});
