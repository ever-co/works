import { describe, expect, it, vi } from 'vitest';

import type { PluginContext } from '../../contracts/plugin-context.interface.js';
import type { PluginSettings, SettingSource } from '../../settings/settings.types.js';
import { createLayeredSettingsContext, type SettingsLevels } from '../../testing/layered-settings-context.js';
import { readScopedSettings, resolveScopedSettings, resolveScopedSettingSources } from '../runtime/state.js';

const USER_ID = 'member-1';
const WORK_ID = 'work-1';

const EVERY_LEVEL: SettingsLevels = {
	work: { oauthToken: 'work-token' },
	user: { oauthToken: 'member-token' },
	admin: { oauthToken: 'admin-token' },
	env: { oauthToken: 'env-token' },
	platform: { oauthToken: 'platform-token' },
	default: { oauthToken: 'default-token' }
};

/** Every level from `from` down, so the expected winner is the highest one left. */
function levelsFrom(from: SettingSource): SettingsLevels {
	const order: SettingSource[] = ['work', 'user', 'admin', 'env', 'platform', 'default'];
	const levels: Partial<Record<SettingSource, PluginSettings>> = {};
	for (const source of order.slice(order.indexOf(from))) {
		levels[source] = EVERY_LEVEL[source];
	}
	return levels;
}

async function resolveBoth(context: PluginContext) {
	const [settings, sources] = await Promise.all([
		resolveScopedSettings(context, USER_ID, WORK_ID),
		resolveScopedSettingSources(context, USER_ID, WORK_ID)
	]);
	return { settings, sources };
}

describe('pipeline settings precedence for one Work and its member', () => {
	it.each<[string, SettingSource, string]>([
		['the Work beats the member', 'work', 'work-token'],
		['the member beats the admin', 'user', 'member-token'],
		['the admin beats the environment', 'admin', 'admin-token'],
		['the environment beats Ever Platform', 'env', 'env-token'],
		['Ever Platform beats the default', 'platform', 'platform-token'],
		['the default applies when nothing else is set', 'default', 'default-token']
	])('%s', async (_name, from, expected) => {
		const { settings, sources } = await resolveBoth(createLayeredSettingsContext(levelsFrom(from)));

		expect(settings.oauthToken).toBe(expected);
		expect(sources.oauthToken).toBe(from);
	});

	it.each<[string, SettingSource]>([
		['admin settings', 'admin'],
		['environment', 'env'],
		['Ever Platform values', 'platform']
	])('uses the token from the installation %s when the Work and the member set none', async (_name, level) => {
		const context = createLayeredSettingsContext({
			user: { model: 'opus' },
			[level]: { oauthToken: 'installation-token' }
		});

		const { settings, sources } = await resolveBoth(context);

		expect(settings).toEqual({ model: 'opus', oauthToken: 'installation-token' });
		expect(sources).toEqual({ model: 'user', oauthToken: level });
	});

	it("keeps the member's own value over the plugin default", async () => {
		const context = createLayeredSettingsContext({ user: { model: 'opus' }, default: { model: 'sonnet' } });

		const { settings, sources } = await resolveBoth(context);

		expect(settings.model).toBe('opus');
		expect(sources.model).toBe('user');
	});

	it("keeps the member's value when the Work saved an empty one", async () => {
		const context = createLayeredSettingsContext({ work: { apiKey: null }, user: { apiKey: 'member-key' } });

		const { settings, sources } = await resolveBoth(context);

		expect(settings.apiKey).toBe('member-key');
		expect(sources.apiKey).toBe('user');
	});

	it("answers the member's read alone when the host gives no source information", async () => {
		const getSettings = vi.fn(() => Promise.resolve({ oauthToken: 'member-token' }));
		const context = { logger: { warn: vi.fn() }, getSettings } as unknown as PluginContext;

		await expect(resolveScopedSettings(context, USER_ID, WORK_ID)).resolves.toEqual({ oauthToken: 'member-token' });
		expect(getSettings).toHaveBeenCalledWith('user', USER_ID);
	});
});

describe('readScopedSettings', () => {
	it('answers the same settings as resolveScopedSettings', async () => {
		const context = createLayeredSettingsContext({
			work: { model: 'haiku' },
			user: { oauthToken: 'member-token' },
			admin: { oauthToken: 'admin-token', apiKey: 'admin-key' }
		});

		const settings = await readScopedSettings(context, USER_ID, WORK_ID);

		expect(settings).toEqual({ model: 'haiku', oauthToken: 'member-token', apiKey: 'admin-key' });
		await expect(resolveScopedSettings(context, USER_ID, WORK_ID)).resolves.toEqual(settings);
	});

	it('rejects when a read fails, so each caller keeps its own error handling', async () => {
		const context: PluginContext = {
			...createLayeredSettingsContext({}),
			getSettings: vi.fn(() => Promise.reject(new Error('database unavailable')))
		};

		await expect(readScopedSettings(context, USER_ID, WORK_ID)).rejects.toThrow('database unavailable');
	});
});
