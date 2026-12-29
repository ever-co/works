import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnknownElementException } from '@nestjs/core/errors/exceptions/unknown-element.exception';

/** APW-09 T18 — the `upstream-pr-status` schedule: its cron, the name it calls, what a tick reports. */

const { createRemoteProxyMock, context } = vi.hoisted(() => ({
    createRemoteProxyMock: vi.fn(),
    context: { current: undefined as unknown },
}));

vi.mock('@trigger.dev/sdk', async () => {
    const { createThisBoundLogger } = await import('./helpers/this-bound-logger');
    return {
        task: vi.fn((params: unknown) => params),
        schedules: { task: (params: unknown) => params },
        logger: createThisBoundLogger({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
    };
});

vi.mock('../trigger/worker/remote-proxy', () => ({ createRemoteProxy: createRemoteProxyMock }));

vi.mock('../trigger/worker/utils/worker-context.utils', () => ({
    withWorkerContext: (_name: string, run: (ctx: unknown) => Promise<unknown>) =>
        run(context.current),
}));

import {
    runUpstreamPrStatusTask,
    UPSTREAM_PR_STATUS_SEAM,
    UpstreamPrStatusWorkerModule,
    upstreamPrStatusTask,
} from '../tasks/trigger/upstream-pr-status.task';

const SWEPT = { skipped: null, scanned: 3, merged: 1, closed: 0, stillOpen: 2, failed: 0 };

describe('upstream-pr-status (APW-09 T18)', () => {
    const previous = process.env.EVER_WORKS_APP_WORKS_ENABLED;
    const runSweep = vi.fn();

    beforeEach(() => {
        process.env.EVER_WORKS_APP_WORKS_ENABLED = 'true';
        runSweep.mockReset().mockResolvedValue(SWEPT);
        context.current = {
            get: (token: unknown) => {
                if (token === UPSTREAM_PR_STATUS_SEAM) return { runSweep };
                throw new UnknownElementException(String(token));
            },
        };
    });

    afterEach(() => {
        if (previous === undefined) delete process.env.EVER_WORKS_APP_WORKS_ENABLED;
        else process.env.EVER_WORKS_APP_WORKS_ENABLED = previous;
    });

    it('runs every ten minutes and calls the service by the name the API publishes', () => {
        expect(upstreamPrStatusTask).toMatchObject({
            id: 'upstream-pr-status',
            cron: '3-59/10 * * * *',
        });
        const providers = Reflect.getMetadata('providers', UpstreamPrStatusWorkerModule);
        const client = {};
        providers[0].useFactory(client);
        expect(createRemoteProxyMock).toHaveBeenCalledWith(client, 'UpstreamStatusService');
    });

    it('reports what the service answered', async () => {
        expect(await runUpstreamPrStatusTask()).toMatchObject({ status: 'swept', summary: SWEPT });

        runSweep.mockResolvedValue({ ...SWEPT, skipped: 'locked' });
        expect(await runUpstreamPrStatusTask()).toMatchObject({
            status: 'skipped',
            reason: 'locked',
        });
    });

    it('reports a failed call instead of throwing it', async () => {
        runSweep.mockRejectedValue(new Error('the API is down'));
        expect(await runUpstreamPrStatusTask()).toMatchObject({
            status: 'failed',
            error: 'the API is down',
        });
    });

    it('does nothing while App Works is off', async () => {
        delete process.env.EVER_WORKS_APP_WORKS_ENABLED;
        expect(await runUpstreamPrStatusTask()).toMatchObject({
            status: 'skipped',
            reason: 'appWorksDisabled',
        });
        expect(runSweep).not.toHaveBeenCalled();
    });
});
