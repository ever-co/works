import { Logger } from '@nestjs/common';
import type { JsonSchema } from '@ever-works/plugin';
import { reasonsOf, servicesOnRows } from './plugin-rows.fixture';

// Same isolation as plugin-operations.service.spec.ts: the facades barrel
// pulls in the whole agent graph.
jest.mock('../../facades', () => ({
    AiFacadeService: class AiFacadeService {},
}));

jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});

const PLUGIN_ID = 'stored-values';

const SCHEMA = {
    type: 'object',
    properties: {
        model: { type: 'string' },
        maxTokens: { type: 'number', minimum: 100, maximum: 2000 },
        retries: { type: 'number', minimum: 0, maximum: 5 },
        apiKey: { type: 'string', minLength: 8, 'x-secret': true },
    },
} as unknown as JsonSchema;

/** Saved before the plugin got its limit of 2,000 tokens. */
const STORED = { model: 'small', maxTokens: 5000 };

/** An account and a Work that hold `STORED`. */
function setUp({ user = STORED, work = null as Record<string, unknown> | null } = {}) {
    return servicesOnRows({
        pluginId: PLUGIN_ID,
        settingsSchema: SCHEMA,
        user: { settings: user },
        work: work && { settings: work },
        installation: STORED,
    });
}

describe('a stored value outside the limits of its setting', () => {
    describe('in the settings of an account', () => {
        it.each([
            ['is sent back unchanged', { ...STORED, model: 'large' }],
            ['is not sent', { model: 'large' }],
        ])('stays when it %s, and the changed setting is saved', async (_case, sent) => {
            const { service, users } = setUp();

            await service.updateUserPluginSettings(PLUGIN_ID, 'user-1', sent);

            expect(users.saved?.settings).toEqual({ model: 'large', maxTokens: 5000 });
        });

        it.each([4000, 5001, '5000'])('is not replaced by %p', async (maxTokens) => {
            const { service, users } = setUp();

            const save = service.updateUserPluginSettings(PLUGIN_ID, 'user-1', { maxTokens });

            expect(await reasonsOf(save)).toContain('maxTokens');
            expect(users.saved?.settings).toEqual(STORED);
        });

        it('does not hide a wrong value of another setting', async () => {
            const { service, users } = setUp();

            const sent = { ...STORED, retries: 9 };
            const reasons = await reasonsOf(
                service.updateUserPluginSettings(PLUGIN_ID, 'user-1', sent),
            );

            expect(reasons).toContain('retries');
            expect(reasons).not.toContain('maxTokens');
            expect(users.saved?.settings).toEqual(STORED);
        });

        it('stays while a secret is saved, and the secret is checked as before', async () => {
            const { service, users } = setUp();
            const save = (apiKey: string) =>
                service.updateUserPluginSettings(PLUGIN_ID, 'user-1', STORED, { apiKey });

            await save('long-enough');
            expect(users.saved?.settings).toEqual(STORED);
            expect(users.saved?.secretSettings).toEqual({ apiKey: 'long-enough' });

            expect(await reasonsOf(save('short'))).toContain('apiKey');
            expect(users.saved?.secretSettings).toEqual({ apiKey: 'long-enough' });
        });

        it('stays when the plugin is enabled again', async () => {
            const { service, users } = setUp();

            await service.enablePluginForUser(PLUGIN_ID, 'user-1', STORED);
            expect(users.saved?.settings).toMatchObject(STORED);

            const other = service.enablePluginForUser(PLUGIN_ID, 'user-1', { maxTokens: 4000 });
            expect(await reasonsOf(other)).toContain('maxTokens');
        });
    });

    describe('in the settings of a Work', () => {
        const small = { model: 'small', maxTokens: 500 };

        it('stays when it is sent back unchanged', async () => {
            const { service, works } = setUp({ user: small, work: STORED });

            const sent = { ...STORED, model: 'large' };
            await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', sent);

            expect(works.saved?.settings).toEqual({ model: 'large', maxTokens: 5000 });
        });

        it('stays when the Work takes it from the account', async () => {
            const { service, works } = setUp({ work: {} });

            await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', {
                model: 'large',
            });

            expect(works.saved?.settings).toEqual({ model: 'large' });
        });

        it('comes back from the account when the Work clears its own value', async () => {
            const { service, works } = setUp({ work: small });

            await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', {
                maxTokens: null,
            });

            expect(works.saved?.settings).toEqual({ model: 'small' });
        });

        it.each([
            ['another one', 4000],
            ['the one of the account', 5000],
        ])('is refused as a new value of the Work: %s', async (_case, maxTokens) => {
            const { service, works } = setUp({ work: small });

            const save = service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', {
                maxTokens,
            });

            expect(await reasonsOf(save)).toContain('maxTokens');
            expect(works.saved?.settings).toEqual(small);
        });

        it.each([
            ['a setting', { maxTokens: 5000 }, undefined],
            ['a secret', undefined, { maxTokens: 5000 }],
        ])(
            'is refused as the first value of the Work, sent as %s',
            async (_case, settings, secrets) => {
                const { service, works } = setUp({ work: {} });

                const save = service.updateWorkPluginSettings(
                    'work-1',
                    PLUGIN_ID,
                    'user-1',
                    settings,
                    secrets,
                );

                expect(await reasonsOf(save)).toContain('maxTokens');
                expect(works.saved?.settings).toEqual({});
                expect(works.saved?.secretSettings).toEqual({});
            },
        );

        it('is refused as a secret when it is stored as a setting, and stays stored', async () => {
            const { service, works } = setUp({ user: small, work: STORED });
            const before = { ...works.saved };

            const save = service.updateWorkPluginSettings(
                'work-1',
                PLUGIN_ID,
                'user-1',
                undefined,
                { maxTokens: 5000 },
            );

            expect(await reasonsOf(save)).toContain('maxTokens');
            expect(works.saved).toEqual(before);
        });

        describe('when the plugin is enabled for it', () => {
            const enable = (
                { service }: ReturnType<typeof setUp>,
                settings: Record<string, unknown>,
            ) => service.enablePluginForWork('work-1', PLUGIN_ID, 'user-1', { settings });

            it.each([
                ['has none itself', null],
                ['has another one itself', small],
            ])('stays in the account while the Work %s', async (_case, work) => {
                const services = setUp({ work });

                await enable(services, { model: 'large' });

                expect(services.works.saved?.settings).toEqual({ ...work, model: 'large' });
                expect(services.users.saved?.settings).toEqual(STORED);
            });

            it('stays when the Work sends its own one back', async () => {
                const services = setUp({ user: small, work: STORED });

                await enable(services, { ...STORED, model: 'large' });

                expect(services.works.saved?.settings).toEqual({ model: 'large', maxTokens: 5000 });
            });

            it.each([
                ['another one', 4000, small],
                ['the one of the account', 5000, small],
                ['the one of the account, for a Work without one', 5000, null],
            ])('is refused as a new value: %s', async (_case, maxTokens, work) => {
                const services = setUp({ work });

                expect(await reasonsOf(enable(services, { maxTokens }))).toContain('maxTokens');
                expect(services.works.saved?.settings).toEqual(work ?? undefined);
            });
        });
    });

    it('stays in the settings of the installation', async () => {
        const { settingsService, plugins } = setUp();

        await settingsService.updateAdminSettings(PLUGIN_ID, { model: 'large' });
        const saved = { model: 'large', maxTokens: 5000 };
        expect(plugins.updateSettings).toHaveBeenCalledWith(PLUGIN_ID, saved, {});

        const other = settingsService.updateAdminSettings(PLUGIN_ID, { maxTokens: 4000 });
        await expect(other).rejects.toThrow('maxTokens');
    });
});
