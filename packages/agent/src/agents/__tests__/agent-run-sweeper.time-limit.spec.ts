import { AgentRunSweeperService } from '../agent-run-sweeper.service';

const HOUR_MS = 60 * 60_000;

/** The stuck sweep and the time limit a run started with. */
describe('AgentRunSweeperService: a run with its own time limit', () => {
    const savedPark = process.env.AGENT_RUN_STALE_PARK_ENABLED;
    let runs: Record<string, jest.Mock>;

    const startedHoursAgo = (hours: number, effectiveTimeoutSeconds: number | null) => ({
        id: `ran-${hours}h`,
        agentId: 'a1',
        triggerKind: 'task',
        status: 'running',
        startedAt: new Date(Date.now() - hours * HOUR_MS),
        createdAt: new Date(Date.now() - hours * HOUR_MS),
        workId: null,
        awaitingInput: false,
        queuedReason: null,
        effectiveTimeoutSeconds,
    });

    beforeEach(() => {
        process.env.AGENT_RUN_STALE_PARK_ENABLED = 'false';
        runs = {
            findStuckNonTerminal: jest.fn().mockResolvedValue([]),
            markStuckFailed: jest.fn(async (ids: string[]) => ids.length),
            parkStaleRunning: jest.fn().mockResolvedValue(0),
            findQueuedTooLong: jest.fn().mockResolvedValue([]),
            setAttention: jest.fn().mockResolvedValue(true),
            findById: jest.fn().mockResolvedValue(null),
        };
    });

    afterEach(() => {
        if (savedPark === undefined) delete process.env.AGENT_RUN_STALE_PARK_ENABLED;
        else process.env.AGENT_RUN_STALE_PARK_ENABLED = savedPark;
    });

    async function sweep() {
        const service = new AgentRunSweeperService(runs as never);
        const { logger } = service as never as { logger: Record<string, () => void> };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        return service.sweepStuckRuns();
    }

    it('leaves a run alone that may still take longer', async () => {
        runs.findStuckNonTerminal.mockResolvedValue([startedHoursAgo(7, 8 * 3600)]);

        const summary = await sweep();

        expect(summary.swept).toBe(0);
        expect(runs.markStuckFailed).not.toHaveBeenCalled();
    });

    it('records the time limit for a run past it, and silence for the others', async () => {
        const pastItsLimit = startedHoursAgo(7, 3600);
        const withoutLimit = startedHoursAgo(9, null);
        runs.findStuckNonTerminal.mockResolvedValue([pastItsLimit, withoutLimit]);

        const summary = await sweep();

        expect(summary.swept).toBe(2);
        expect(runs.markStuckFailed).toHaveBeenCalledWith(
            [pastItsLimit.id],
            expect.stringContaining('stuck-timeout'),
            'timeout',
        );
        expect(runs.markStuckFailed).toHaveBeenCalledWith(
            [withoutLimit.id],
            expect.stringContaining('stuck-timeout'),
        );
    });
});
