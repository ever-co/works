import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginContext } from '@ever-works/plugin';
import { OpenRouterPlugin } from '../openrouter.plugin';
import { completion, mockOpenRouter, openRouterError } from './mock-openrouter';

const context = {
	pluginId: 'openrouter',
	logger: { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
	getSettings: vi.fn().mockResolvedValue({})
} as unknown as PluginContext;

const SETTINGS = { apiKey: 'sk-or-test' };
const keyAnswer = (data: Record<string, unknown>) => ({ status: 200, body: { data } });

describe('OpenRouterPlugin.checkCredential', () => {
	let plugin: OpenRouterPlugin;

	beforeEach(async () => {
		plugin = new OpenRouterPlugin();
		await plugin.onLoad(context);
	});

	afterEach(() => vi.unstubAllGlobals());

	it('accepts a key and says when it ends, without asking a model', async () => {
		const { fetchMock } = mockOpenRouter(keyAnswer({ label: 'Team', expires_at: '2027-12-31T23:59:59Z' }));

		await expect(plugin.checkCredential(SETTINGS)).resolves.toEqual({
			ok: true,
			expiresAt: new Date('2027-12-31T23:59:59Z')
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith(
			'https://openrouter.ai/api/v1/key',
			expect.objectContaining({ headers: { Authorization: 'Bearer sk-or-test' } })
		);
	});

	it.each([[{ label: 'Team', expires_at: null }], [{ label: 'Team' }]])(
		'reports no end for a key without one: %o',
		async (data) => {
			mockOpenRouter(keyAnswer(data));
			await expect(plugin.checkCredential(SETTINGS)).resolves.toEqual({ ok: true });
		}
	);

	it.each([
		[401, true],
		[403, false],
		[500, false]
	])('on a %i answer, calls the key refused: %s', async (status, rejected) => {
		mockOpenRouter(openRouterError(status, 'no'));
		await expect(plugin.checkCredential(SETTINGS)).resolves.toEqual({ ok: false, rejected });
	});

	it('refuses a management key, which no model accepts', async () => {
		mockOpenRouter(keyAnswer({ label: 'Admin', is_management_key: true }));
		await expect(plugin.checkCredential(SETTINGS)).resolves.toEqual({ ok: false, rejected: true });
	});

	it('keeps the test answer for another address, which may have no such page', async () => {
		const { fetchMock } = mockOpenRouter(completion('some/model', 'OK'));
		const settings = { ...SETTINGS, baseUrl: 'https://gateway.example.com/v1' };

		await expect(plugin.checkCredential(settings)).resolves.toEqual({ ok: true, rejected: false });
		expect(String(fetchMock.mock.calls[0][0])).toContain('gateway.example.com');
	});
});
