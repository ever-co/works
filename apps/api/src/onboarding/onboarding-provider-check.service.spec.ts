import {
    OnboardingProviderCheckService,
    PROVIDER_CHECK_GIVE_UP_MS,
    PROVIDER_CHECK_RETRY_MS,
} from './onboarding-provider-check.service';

const SOFIA = 'user-sofia';

function harness(success: boolean) {
    const plugins = [{ pluginId: 'openrouter', updatedAt: new Date('2026-12-01T09:00:00Z') }];
    const ai = {
        testConnection: jest.fn(async () => ({
            success,
            provider: success ? 'openrouter' : 'unknown',
            model: 'any',
            responseTime: 5,
            error: success ? undefined : 'key sk-secret was refused',
        })),
    };
    const service = new OnboardingProviderCheckService(
        ai as never,
        { findByUser: jest.fn(async () => plugins) } as never,
    );
    return { service, ai, plugins };
}

describe('OnboardingProviderCheckService', () => {
    beforeEach(() => {
        jest.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('checks the provider the Agents would use, once a day while it works', async () => {
        const { service, ai } = harness(true);

        const first = await service.check(SOFIA);
        jest.advanceTimersByTime(23 * 60 * 60 * 1000);
        await service.check(SOFIA);
        expect(first).toMatchObject({ connected: true, providerId: 'openrouter' });
        expect(ai.testConnection).toHaveBeenCalledTimes(1);
        expect(ai.testConnection).toHaveBeenCalledWith({ userId: SOFIA });

        jest.advanceTimersByTime(60 * 60 * 1000);
        await service.check(SOFIA);
        expect(ai.testConnection).toHaveBeenCalledTimes(2);
    });

    it('repeats a failed check after ten minutes, not on every read', async () => {
        const { service, ai } = harness(false);

        await service.check(SOFIA);
        jest.advanceTimersByTime(PROVIDER_CHECK_RETRY_MS - 1);
        await service.check(SOFIA);
        expect(ai.testConnection).toHaveBeenCalledTimes(1);

        jest.advanceTimersByTime(1);
        await service.check(SOFIA);
        expect(ai.testConnection).toHaveBeenCalledTimes(2);
    });

    it('checks again as soon as the person changed a plugin', async () => {
        const { service, ai, plugins } = harness(false);

        await service.check(SOFIA);
        plugins[0].updatedAt = new Date('2026-12-01T10:01:00Z');
        await service.check(SOFIA);

        expect(ai.testConnection).toHaveBeenCalledTimes(2);
    });

    it('never passes on what the provider said', async () => {
        const { service } = harness(false);

        const result = await service.check(SOFIA);

        expect(JSON.stringify(result)).not.toContain('sk-secret');
        expect(result.providerId).toBeNull();
    });

    it('shares a running check, and gives up on one that never answers', async () => {
        const { service, ai } = harness(true);
        ai.testConnection.mockReturnValue(new Promise(() => undefined));

        void service.check(SOFIA);
        await jest.advanceTimersByTimeAsync(0);
        void service.check(SOFIA);
        await jest.advanceTimersByTimeAsync(0);
        expect(ai.testConnection).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(PROVIDER_CHECK_GIVE_UP_MS);
        void service.check(SOFIA);
        await jest.advanceTimersByTimeAsync(0);
        expect(ai.testConnection).toHaveBeenCalledTimes(2);
    });
});
