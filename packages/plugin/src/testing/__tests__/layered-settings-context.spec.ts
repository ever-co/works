import { describe, expect, it } from 'vitest';

import { createLayeredSettingsContext } from '../layered-settings-context.js';

const LEVELS = {
	work: { model: 'haiku' },
	user: { model: 'opus', apiKey: 'member-key' },
	admin: { oauthToken: 'admin-token' },
	env: { oauthToken: 'env-token', baseUrl: 'https://env.example.com' },
	platform: { region: 'eu' },
	default: { model: 'sonnet', maxTurns: 10 }
};

describe('createLayeredSettingsContext', () => {
	it("resolves a Work read through the Work's level and the installation's, never the member's", async () => {
		const context = createLayeredSettingsContext(LEVELS);

		await expect(context.getResolvedSettings('work', 'work-1')).resolves.toEqual({
			model: { key: 'model', value: 'haiku', source: 'work', isFallback: false },
			oauthToken: { key: 'oauthToken', value: 'admin-token', source: 'admin', isFallback: false },
			baseUrl: { key: 'baseUrl', value: 'https://env.example.com', source: 'env', isFallback: true },
			region: { key: 'region', value: 'eu', source: 'platform', isFallback: true },
			maxTurns: { key: 'maxTurns', value: 10, source: 'default', isFallback: true }
		});
	});

	it("resolves a member read through the member's level and the installation's, never the Work's", async () => {
		const context = createLayeredSettingsContext(LEVELS);

		await expect(context.getSettings('user', 'member-1')).resolves.toEqual({
			model: 'opus',
			apiKey: 'member-key',
			oauthToken: 'admin-token',
			baseUrl: 'https://env.example.com',
			region: 'eu',
			maxTurns: 10
		});
	});

	it("resolves an unscoped read through the installation's levels only", async () => {
		const context = createLayeredSettingsContext(LEVELS);

		await expect(context.getSettings()).resolves.toEqual({
			oauthToken: 'admin-token',
			baseUrl: 'https://env.example.com',
			region: 'eu',
			model: 'sonnet',
			maxTurns: 10
		});
	});
});
