import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Cache } from 'cache-manager';
import {
    resolveScopedSettings,
    resolveScopedSettingSources,
    type JsonSchema,
    type SettingSource,
} from '@ever-works/plugin';
import { CustomCapabilityRegistryService } from '../services/custom-capability-registry.service';
import { PluginContextFactoryService } from '../services/plugin-context-factory.service';
import { PluginPlatformSettingsService } from '../services/plugin-platform-settings.service';
import type { PluginRegistryService } from '../services/plugin-registry.service';
import { PluginSettingsService } from '../services/plugin-settings.service';
import type { PluginRepository } from '../repositories/plugin.repository';
import type { UserPluginRepository } from '../repositories/user-plugin.repository';
import type { WorkPluginRepository } from '../repositories/work-plugin.repository';

jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);

/**
 * A generation's settings, read through the plugin's own shared context the way
 * the pipeline plugins read them, resolve in the documented order for the run's
 * Work and member: Work, member, admin, env, Ever Platform, default.
 */
const PLUGIN = 'precedence-pipeline-plugin';
const ENV_TOKEN = 'EW_PRECEDENCE_SPEC_OAUTH_TOKEN';
const USER_ID = 'member-1';
const WORK_ID = 'work-1';

const SCHEMA: JsonSchema = {
    type: 'object',
    properties: {
        oauthToken: {
            type: 'string',
            default: 'default-token',
            'x-secret': true,
            'x-envVar': ENV_TOKEN,
            'x-scope': 'user',
        },
        model: { type: 'string', default: 'sonnet', 'x-scope': 'user' },
    },
} as JsonSchema;

interface StoredLevels {
    work?: Record<string, unknown>;
    user?: Record<string, unknown>;
    admin?: Record<string, unknown>;
    env?: string;
    platform?: Record<string, unknown>;
}

function stored(
    secrets: Record<string, unknown> | undefined,
    settings: Record<string, unknown> = {},
) {
    if (!secrets) return null;
    return {
        settings,
        secretSettings: secrets,
        metadata: { settingsDefaultShadowsNormalizedAt: '2026-01-01T00:00:00.000Z' },
        workId: WORK_ID,
    };
}

function buildPluginContext(levels: StoredLevels) {
    if (levels.env !== undefined) process.env[ENV_TOKEN] = levels.env;

    const registry = {
        get: jest.fn(() => ({
            plugin: { id: PLUGIN, settingsSchema: SCHEMA, configurationMode: 'user-required' },
            state: 'loaded',
        })),
    } as unknown as PluginRegistryService;
    const pluginRepository = {
        findByPluginId: jest.fn(() => Promise.resolve(stored(levels.admin ?? {}))),
    } as unknown as PluginRepository;
    const userPluginRepository = {
        findByUserAndPlugin: jest.fn(() => Promise.resolve(stored(levels.user))),
    } as unknown as UserPluginRepository;
    const workPluginRepository = {
        findByWorkAndPlugin: jest.fn(() => Promise.resolve(stored(levels.work))),
        updateByWorkAndPlugin: jest.fn(() => Promise.resolve()),
    } as unknown as WorkPluginRepository;
    const platform = new PluginPlatformSettingsService();
    if (levels.platform) {
        const handedOver = levels.platform;
        platform.register(PLUGIN, () => Promise.resolve(handedOver));
    }

    const settingsService = new PluginSettingsService(
        registry,
        pluginRepository,
        userPluginRepository,
        workPluginRepository,
        new EventEmitter2(),
        undefined,
        undefined,
        platform,
    );
    const factory = new PluginContextFactoryService(
        { platformVersion: '1.0.0', environment: 'test' },
        registry,
        settingsService,
        new CustomCapabilityRegistryService(),
        new EventEmitter2(),
        { get: jest.fn(), set: jest.fn(), del: jest.fn() } as unknown as Cache,
    );
    // The lifecycle manager hands each plugin a context created without a member or a Work.
    return factory.createContext(PLUGIN);
}

async function resolveForRun(levels: StoredLevels) {
    const context = buildPluginContext(levels);
    const [settings, sources] = await Promise.all([
        resolveScopedSettings(context, USER_ID, WORK_ID),
        resolveScopedSettingSources(context, USER_ID, WORK_ID),
    ]);
    return { settings, sources };
}

const EVERY_LEVEL: StoredLevels = {
    work: { oauthToken: 'work-token' },
    user: { oauthToken: 'member-token' },
    admin: { oauthToken: 'admin-token' },
    env: 'env-token',
    platform: { oauthToken: 'platform-token' },
};

function levelsFrom(from: Exclude<SettingSource, 'default'>): StoredLevels {
    const order: (keyof StoredLevels)[] = ['work', 'user', 'admin', 'env', 'platform'];
    const levels: StoredLevels = {};
    for (const level of order.slice(order.indexOf(from))) {
        Object.assign(levels, { [level]: EVERY_LEVEL[level] });
    }
    return levels;
}

describe('pipeline settings read through a plugin context, for one Work and its member', () => {
    afterEach(() => {
        Reflect.deleteProperty(process.env, ENV_TOKEN);
    });

    it.each<[string, Exclude<SettingSource, 'default'>, string]>([
        ['the Work beats the member', 'work', 'work-token'],
        ['the member beats the admin', 'user', 'member-token'],
        ['the admin beats the environment', 'admin', 'admin-token'],
        ['the environment beats Ever Platform', 'env', 'env-token'],
        ['Ever Platform beats the default', 'platform', 'platform-token'],
    ])('%s', async (_name, from, expected) => {
        const { settings, sources } = await resolveForRun(levelsFrom(from));

        expect(settings.oauthToken).toBe(expected);
        expect(sources.oauthToken).toBe(from);
    });

    it('answers the default when no level sets a value', async () => {
        const { settings, sources } = await resolveForRun({});

        expect(settings.oauthToken).toBe('default-token');
        expect(sources.oauthToken).toBe('default');
    });

    it.each<[string, StoredLevels, SettingSource]>([
        ['admin settings', { admin: { oauthToken: 'installation-token' } }, 'admin'],
        ['environment', { env: 'installation-token' }, 'env'],
        ['Ever Platform values', { platform: { oauthToken: 'installation-token' } }, 'platform'],
    ])(
        'uses the installation token from its %s when the member set none',
        async (_name, installation, source) => {
            const { settings, sources } = await resolveForRun({
                ...installation,
                user: { model: 'opus' },
            });

            expect(settings.oauthToken).toBe('installation-token');
            expect(sources.oauthToken).toBe(source);
            expect(settings.model).toBe('opus');
        },
    );

    it("keeps the member's own value over the plugin default", async () => {
        const { settings, sources } = await resolveForRun({ user: { model: 'opus' } });

        expect(settings.model).toBe('opus');
        expect(sources.model).toBe('user');
    });
});
