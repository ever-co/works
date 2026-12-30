import { describe, it, expect, vi } from 'vitest';

/**
 * A later generation run in the worker, on a website whose owner switched "Update automatically"
 * on, takes the documented update path. `WebsiteGeneratorService` takes `WebsiteUpdateService` as
 * an @Optional() dependency, and the worker lists its providers one by one, so a missing entry
 * would not fail anything: the website would only be left as it is, with a warning in the log.
 */

const { triggerConfig } = vi.hoisted(() => ({
    triggerConfig: {
        shouldUseTrigger: vi.fn(),
        getSecretKey: vi.fn(),
        getApiUrl: vi.fn(),
        getMachine: vi.fn(),
        getInternalBaseUrl: vi.fn(() => 'http://api.test.svc.cluster.local/internal/trigger'),
        getInternalSecret: vi.fn(() => 'test-secret'),
        getInternalRequestTimeoutMs: vi.fn(() => 45000),
    },
}));

vi.mock('@trigger.dev/sdk', () => ({
    configure: vi.fn(),
    runs: { cancel: vi.fn() },
    task: vi.fn().mockImplementation(() => ({ id: 'mock-task' })),
    schedules: { task: vi.fn().mockImplementation(() => ({ id: 'mock-schedule-task' })) },
    logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock('@ever-works/agent/config', () => ({
    config: {
        trigger: triggerConfig,
        subscriptions: { getDispatchIntervalMinutes: vi.fn(() => 5) },
    },
}));

const { WebsiteGeneratorService, WebsiteUpdateService, BranchSyncService } =
    await import('@ever-works/agent/generators');
const { TriggerWorkerModule } = await import('../trigger/worker/modules/trigger-worker.module');

describe('the worker’s website step', () => {
    const providers = (Reflect.getMetadata('providers', TriggerWorkerModule) as unknown[]) ?? [];

    it('provides the update path next to the website generator', () => {
        expect(providers).toContain(WebsiteGeneratorService);
        expect(providers).toContain(WebsiteUpdateService);
    });

    it('provides what the update path needs', () => {
        expect(providers).toContain(BranchSyncService);
    });
});
