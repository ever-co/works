import { describe, expect, it, vi } from 'vitest';
import type { PluginContext } from '@ever-works/plugin';
import { createLayeredSettingsContext } from '@ever-works/plugin/testing';

import { resolveSettings } from '../utils/pipeline-helpers.js';

const USER_ID = 'member-1';
const WORK_ID = 'work-1';

describe('agent-pipeline generation settings for one Work and its member', () => {
	it("uses the Work's value over the member's", async () => {
		const context = createLayeredSettingsContext({
			work: { apiKey: 'work-key' },
			user: { apiKey: 'member-key' },
			admin: { apiKey: 'admin-key' }
		});

		await expect(resolveSettings(context, USER_ID, WORK_ID)).resolves.toEqual({ apiKey: 'work-key' });
	});

	it("uses the member's own value over the installation's", async () => {
		const context = createLayeredSettingsContext({
			user: { apiKey: 'member-key' },
			admin: { apiKey: 'admin-key' },
			env: { apiKey: 'env-key' },
			platform: { apiKey: 'platform-key' }
		});

		await expect(resolveSettings(context, USER_ID, WORK_ID)).resolves.toEqual({ apiKey: 'member-key' });
	});

	it("uses the installation's value when the Work and the member set none", async () => {
		const context = createLayeredSettingsContext({
			user: { model: 'member-model' },
			env: { apiKey: 'installation-key' }
		});

		await expect(resolveSettings(context, USER_ID, WORK_ID)).resolves.toEqual({
			model: 'member-model',
			apiKey: 'installation-key'
		});
	});

	it('still answers no settings when a read fails', async () => {
		const context: PluginContext = {
			...createLayeredSettingsContext({ user: { apiKey: 'member-key' } }),
			getSettings: vi.fn(() => Promise.reject(new Error('database unavailable')))
		};

		await expect(resolveSettings(context, USER_ID, WORK_ID)).resolves.toEqual({});
	});
});
