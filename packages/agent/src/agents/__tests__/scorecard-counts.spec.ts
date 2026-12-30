import type { AgentScorecardMetric } from '../../entities/agent.entity';
import {
    hasCountedMetrics,
    resolveScorecardWindow,
    withScorecardCounts,
    type ScorecardCountReader,
} from '../scorecard-counts';
import { scorecardStatus, toStoredScorecard, validateScorecard } from '../scorecard';

const NOW = new Date('2026-12-30T12:00:00.000Z');

function metric(overrides: Partial<AgentScorecardMetric> = {}): AgentScorecardMetric {
    return {
        key: 'prs-merged',
        label: 'Pull requests merged',
        target: 10,
        current: null,
        period: 'monthly',
        countedFrom: 'prs-merged',
        ...overrides,
    };
}

const TYPED = metric({ key: 'nps', label: 'NPS', current: 7, countedFrom: undefined });

describe('resolveScorecardWindow', () => {
    it.each([
        ['weekly', '2026-12-27T23:00:00.000Z', '2027-01-03T23:00:00.000Z'],
        ['monthly', '2026-11-30T23:00:00.000Z', '2026-12-31T23:00:00.000Z'],
        ['quarterly', '2026-09-30T22:00:00.000Z', '2026-12-31T23:00:00.000Z'],
    ] as const)('%s starts and ends at midnight in Paris', (period, from, to) => {
        const window = resolveScorecardWindow(period, 'Europe/Paris', NOW);
        expect(window).toEqual({ from: new Date(from), to: new Date(to) });
    });

    it('is already in the next month where the person is', () => {
        const lastEvening = new Date('2026-12-31T16:00:00.000Z');
        const window = resolveScorecardWindow('monthly', 'Asia/Tokyo', lastEvening);
        expect(window.from).toEqual(new Date('2026-12-31T15:00:00.000Z'));
    });
});

describe('withScorecardCounts', () => {
    it('fills in the number of a counted metric and leaves a typed one alone', async () => {
        const read = jest.fn<ReturnType<ScorecardCountReader>, Parameters<ScorecardCountReader>>(
            async () => new Map([['hugo', 9]]),
        );
        const agents = [
            { id: 'hugo', scorecard: [metric(), TYPED] },
            { id: 'new', scorecard: [metric()] },
        ];

        const [hugo, fresh] = await withScorecardCounts(agents, read, {
            timezone: 'UTC',
            now: NOW,
        });

        expect(hugo.scorecard).toEqual([metric({ current: 9 }), TYPED]);
        expect(fresh.scorecard).toEqual([metric({ current: 0 })]);
        expect(read).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledWith('prs-merged', ['hugo', 'new'], {
            from: new Date('2026-12-01T00:00:00.000Z'),
            to: new Date('2027-01-01T00:00:00.000Z'),
        });
    });

    it('reads nothing for cards from before', async () => {
        const read = jest.fn();
        const agents = [
            { id: 'old', scorecard: [TYPED] },
            { id: 'none', scorecard: null },
        ];
        expect(hasCountedMetrics(agents)).toBe(false);
        await expect(withScorecardCounts(agents, read, { timezone: 'UTC' })).resolves.toBe(agents);
        expect(read).not.toHaveBeenCalled();
    });

    it('answers null, not 0, for a count that failed, and still counts the others', async () => {
        const read: ScorecardCountReader = async (source) => {
            if (source === 'prs-merged') throw new Error('database is away');
            return new Map([['hugo', 4]]);
        };
        const runs = metric({ key: 'runs', countedFrom: 'runs-completed' });
        const onReadError = jest.fn();

        const [hugo] = await withScorecardCounts(
            [{ id: 'hugo', scorecard: [metric({ floor: 2 }), runs] }],
            read,
            { timezone: 'UTC', now: NOW, onReadError },
        );

        expect(hugo.scorecard?.map((entry) => entry.current)).toEqual([null, 4]);
        expect(scorecardStatus(hugo.scorecard![0])).toBeNull();
        expect(onReadError).toHaveBeenCalledWith('prs-merged', expect.any(Error));
    });
});

describe('a counted metric on its way in', () => {
    it('is stored without a number, whatever was sent', () => {
        expect(toStoredScorecard([metric({ current: 12 }), TYPED])).toEqual([metric(), TYPED]);
    });

    it('needs no number, a typed one does', () => {
        expect(validateScorecard([metric()])).toBeNull();
        expect(validateScorecard([metric({ countedFrom: null })])).toContain('finite numbers');
    });

    it('refuses a source that does not exist', () => {
        const unknown = metric({ countedFrom: 'commits' as never });
        expect(validateScorecard([unknown])).toContain('countedFrom must be one of');
    });
});
