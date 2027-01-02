import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { JsonSchema } from '@ever-works/plugin';
import { PluginOperationsService } from '../services/plugin-operations.service';
import { SettingsSchemaValidatorService } from '../services/settings-schema-validator.service';
import { createRegistry, registerColdPlugin, type ColdPluginSpec } from './cold-plugin.fixture';

// Same isolation as plugin-operations.service.spec.ts: the facades barrel
// pulls in the whole agent graph.
jest.mock('../../facades', () => ({
    AiFacadeService: class AiFacadeService {},
}));

jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

const PLUGIN_ID = 'broken-on-disk';
const SCHEMA = {
    type: 'object',
    properties: { region: { type: 'string' } },
} as unknown as JsonSchema;

function createService(plugin: Partial<ColdPluginSpec>) {
    const registry = createRegistry();
    // Assigned onto the caller's object: a spread would read a `failing` getter once.
    registerColdPlugin(registry, Object.assign(plugin, { id: PLUGIN_ID, settingsSchema: SCHEMA }));

    const row = { pluginId: PLUGIN_ID, enabled: true, settings: {}, secretSettings: {} };
    const pluginRows = { findOne: jest.fn(async () => ({ id: 'entity-1', pluginId: PLUGIN_ID })) };
    const createRows = () => ({
        find: jest.fn(async () => []),
        findOne: jest.fn(async () => ({ ...row })),
        create: jest.fn((created: unknown) => created),
        save: jest.fn(async (saved: unknown) => saved),
    });
    const userRows = createRows();
    const workRows = createRows();
    const settingsService = {
        getSettings: jest.fn(async () => ({})),
        getResolvedSettings: jest.fn(async () => ({})),
        updateUserSettings: jest.fn(),
        updateWorkSettings: jest.fn(),
    };
    const service = new PluginOperationsService(
        pluginRows as never,
        userRows as never,
        workRows as never,
        registry,
        new SettingsSchemaValidatorService(),
        settingsService as never,
        {} as never,
        new EventEmitter2(),
        undefined,
        { ensureCanEdit: jest.fn(), ensureCanView: jest.fn() } as never,
    );
    return { service, userRows, workRows, settingsService };
}

describe('PluginOperationsService: settings of a plugin that cannot be loaded', () => {
    const settings = { region: 'eu' };

    it.each([
        [
            'saving them for a Work',
            (service: PluginOperationsService) =>
                service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', settings),
        ],
        [
            'saving them for the account',
            (service: PluginOperationsService) =>
                service.updateUserPluginSettings(PLUGIN_ID, 'user-1', settings),
        ],
        [
            'enabling the plugin for a Work with them',
            (service: PluginOperationsService) =>
                service.enablePluginForWork('work-1', PLUGIN_ID, 'user-1', { settings }),
        ],
    ])('says so and stores nothing when %s', async (_, save) => {
        const { service, userRows, workRows, settingsService } = createService({ failing: true });

        const error = await save(service).then(
            () => undefined,
            (caught: unknown) => caught,
        );

        expect(error).toBeInstanceOf(ServiceUnavailableException);
        expect((error as ServiceUnavailableException).getResponse()).toEqual({
            status: 'error',
            code: 'PLUGIN_LOAD_FAILED',
            message: expect.stringContaining('could not be loaded on this server'),
        });
        expect(userRows.save).not.toHaveBeenCalled();
        expect(workRows.save).not.toHaveBeenCalled();
        expect(settingsService.updateUserSettings).not.toHaveBeenCalled();
        expect(settingsService.updateWorkSettings).not.toHaveBeenCalled();
    });

    it('still saves them for a plugin whose onLoad failed, which may need them', async () => {
        const { service, workRows } = createService({
            onLoadFails: true,
            members: { validateSettings: () => ({ valid: true }) },
        });

        await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', settings);

        expect(workRows.save).toHaveBeenCalledWith(
            expect.objectContaining({ settings: expect.objectContaining(settings) }),
        );
    });

    it('saves them when the plugin loads on a second try and has no check of its own', async () => {
        let tries = 0;
        const { service, workRows } = createService({
            get failing() {
                tries += 1;
                return tries === 1;
            },
        });

        await service.updateWorkPluginSettings('work-1', PLUGIN_ID, 'user-1', settings);

        expect(tries).toBe(2);
        expect(workRows.save).toHaveBeenCalledWith(
            expect.objectContaining({ settings: expect.objectContaining(settings) }),
        );
    });
});
