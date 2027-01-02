import { Logger } from '@nestjs/common';
import type { JsonSchema } from '@ever-works/plugin';
import { PluginSecretEncService } from '../services/plugin-secret-enc.service';
import { reasonsOf, type SavedSettings, servicesOnRows } from './plugin-rows.fixture';

// Same isolation as plugin-operations.service.spec.ts: the facades barrel
// pulls in the whole agent graph.
jest.mock('../../facades', () => ({
    AiFacadeService: class AiFacadeService {},
}));

jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});

const PLUGIN_ID = 'clear-settings';

const secret = { type: 'string', minLength: 8, 'x-secret': true };

const SCHEMA = {
    type: 'object',
    properties: { model: { type: 'string' }, apiKey: secret, webhookKey: secret },
};

const SAVED = {
    settings: { model: 'small' },
    secretSettings: { apiKey: 'demo-api-key', webhookKey: 'demo-webhook-key' },
};

/** What Reset sends: null for everything the row has of its own. */
const RESET = [{ model: null }, { apiKey: null, webhookKey: null }] as const;

interface Rows {
    user?: SavedSettings;
    work?: SavedSettings;
    required?: string[];
    secretEnc?: PluginSecretEncService;
}

function setUp({ user = { settings: {} }, work = { settings: {} }, required, secretEnc }: Rows) {
    const settingsSchema = { ...SCHEMA, required } as unknown as JsonSchema;
    return servicesOnRows({ pluginId: PLUGIN_ID, settingsSchema, user, work, secretEnc });
}

type Change = Record<string, unknown> | undefined;

describe.each(['account', 'work'] as const)(
    'clearing the plugin settings of a row (%s)',
    (scope) => {
        const isAccount = scope === 'account';

        function setUpRow(row: SavedSettings, others: Omit<Rows, 'user' | 'work'> = {}) {
            const { service, users, works } = setUp({
                [isAccount ? 'user' : 'work']: row,
                ...others,
            });
            const save = (settings: Change, secrets?: Change) =>
                isAccount
                    ? service.updateUserPluginSettings(PLUGIN_ID, 'user-1', settings, secrets)
                    : service.updateWorkPluginSettings(
                          'work-1',
                          PLUGIN_ID,
                          'user-1',
                          settings,
                          secrets,
                      );
            return { save, table: isAccount ? users : works };
        }

        it('removes the settings together with the secrets', async () => {
            const { save, table } = setUpRow(SAVED);

            await save(...RESET);

            expect(table.saved).toMatchObject({ settings: {}, secretSettings: {} });
            expect(Object.keys(table.saved!.settings)).toEqual([]);
            expect(Object.keys(table.saved!.secretSettings)).toEqual([]);
        });

        it('removes one secret and keeps the other', async () => {
            const { save, table } = setUpRow(SAVED);

            await save(undefined, { apiKey: null });

            expect(table.saved!.settings).toEqual({ model: 'small' });
            expect(table.saved!.secretSettings).toEqual({ webhookKey: 'demo-webhook-key' });
        });

        it('removes a secret that was once stored among the plain settings', async () => {
            const { save, table } = setUpRow({
                settings: { model: 'small', apiKey: 'demo-api-key' },
            });

            const answer = await save(undefined, { apiKey: null });

            expect(table.saved!.settings).toEqual({ model: 'small' });
            expect(table.saved!.secretSettings).toEqual({});
            expect(JSON.stringify(answer)).not.toContain('demo');
        });

        it('changes nothing when a required secret would be missing', async () => {
            const { save, table } = setUpRow(SAVED, { required: ['apiKey'] });

            expect(await reasonsOf(save(...RESET))).toContain('apiKey');

            expect(table.saved).toMatchObject(SAVED);
            expect(table.save).not.toHaveBeenCalled();
            expect(table.updateSettings).not.toHaveBeenCalled();
        });

        describe('with encrypted secrets', () => {
            const before = process.env.PLUGIN_SECRET_ENCRYPTION_KEY;
            beforeAll(() => {
                process.env.PLUGIN_SECRET_ENCRYPTION_KEY = '01'.repeat(32);
            });
            afterAll(() => {
                if (before === undefined) delete process.env.PLUGIN_SECRET_ENCRYPTION_KEY;
                else process.env.PLUGIN_SECRET_ENCRYPTION_KEY = before;
            });

            it('removes one and keeps the other readable', async () => {
                const secretEnc = new PluginSecretEncService();
                const secretSettings = secretEnc.encryptRecord(SAVED.secretSettings);
                const { save, table } = setUpRow({ settings: {}, secretSettings }, { secretEnc });

                await save(undefined, { apiKey: null });

                const { webhookKey, ...others } = table.saved!.secretSettings;
                expect(others).toEqual({});
                expect(webhookKey).not.toBe('demo-webhook-key');
                expect(secretEnc.decryptRecord({ webhookKey })).toEqual({
                    webhookKey: 'demo-webhook-key',
                });
            });
        });
    },
);

describe('clearing the plugin settings of a Work', () => {
    it('goes back to the required secret of the account', async () => {
        const { service, works, users } = setUp({ user: SAVED, work: SAVED, required: ['apiKey'] });

        await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', ...RESET);

        expect(works.saved!.settings).toEqual({});
        expect(works.saved!.secretSettings).toEqual({});
        expect(users.saved).toMatchObject(SAVED);
    });

    it('saves a secret of its own while a required one comes from the account', async () => {
        const { service, works } = setUp({ user: SAVED, required: ['apiKey'] });

        await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', undefined, {
            webhookKey: 'demo-own-key',
        });

        expect(works.saved!.secretSettings).toEqual({ webhookKey: 'demo-own-key' });
    });
});

describe('the check of a secret', () => {
    it('stays for a save that no one has checked before', async () => {
        const { settingsService, users } = setUp({ user: SAVED });

        const save = settingsService.updateUserSettings(PLUGIN_ID, 'user-1', { apiKey: 'short' });

        await expect(save).rejects.toThrow('apiKey');
        expect(users.saved).toMatchObject(SAVED);
    });
});
