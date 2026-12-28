import { describe, expect, it, vi } from 'vitest';
import type { NodeConfig } from 'ever-works-node';
import { createNodeConfigFile } from './node-config-file';
import { createPauseRecord } from './pause-record';

const ENROLLED: NodeConfig = {
	apiUrl: 'https://api.example.com',
	nodeId: 'node-1',
	secret: 'test-secret-of-a-test-node',
	kind: 'desktop-node',
	capabilities: ['os:windows'],
	heartbeatIntervalMs: 60_000,
	enrolledAt: '2026-12-28T10:00:00.000Z'
};

function setup(tellPlatform: (paused: boolean) => Promise<void>, platformStatus: () => string | null = () => 'online') {
	let stored: NodeConfig | null = { ...ENROLLED };
	const file = createNodeConfigFile({
		load: async () => stored,
		save: async (config) => {
			stored = config;
		}
	});
	const logger = { warn: vi.fn(), redact: (message: string) => message };
	const pause = createPauseRecord({
		save: async (paused) => {
			await file.change((current) => ({ ...current, paused }));
		},
		tellPlatform,
		platformStatus,
		logger
	});
	return { pause, file, logger, config: () => stored };
}

describe('a pause that lasts', () => {
	it('is saved with the enrollment and told to the platform', async () => {
		const told: boolean[] = [];
		const { pause, config } = setup(async (paused) => void told.push(paused));
		await pause.record(true);
		expect(config()).toEqual({ ...ENROLLED, paused: true });
		await pause.record(false);
		expect(config()?.paused).toBe(false);
		expect(told).toEqual([true, false]);
	});

	it('is saved when the platform cannot be reached, and told after the next heartbeat', async () => {
		const tellPlatform = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
		const { pause, config, logger } = setup(tellPlatform);
		await pause.record(true);
		expect(config()?.paused).toBe(true);
		expect(logger.warn).toHaveBeenCalledTimes(1);

		await pause.retry();
		await pause.retry();
		expect(tellPlatform.mock.calls).toEqual([[true], [true]]);
	});

	it('sends only the newest press, and nothing for an enrollment that is gone', async () => {
		const tellPlatform = vi.fn().mockRejectedValue(new Error('offline'));
		const { pause, config } = setup(tellPlatform);
		void pause.record(true);
		void pause.record(false);
		await pause.record(true);
		expect(config()?.paused).toBe(true);
		expect(tellPlatform.mock.calls).toEqual([[true]]);

		pause.forget();
		await pause.retry();
		expect(tellPlatform).toHaveBeenCalledTimes(1);
	});

	it('is told after a restart when the platform did not hear of it before', async () => {
		const tellPlatform = vi.fn().mockResolvedValue(undefined);
		const { pause } = setup(tellPlatform);
		pause.startPaused();
		await pause.retry();
		await pause.retry();
		expect(tellPlatform.mock.calls).toEqual([[true]]);
	});

	it('is not told again after a restart when Fleet already shows it', async () => {
		const tellPlatform = vi.fn().mockResolvedValue(undefined);
		const { pause } = setup(tellPlatform, () => 'paused');
		pause.startPaused();
		await pause.retry();
		expect(tellPlatform).not.toHaveBeenCalled();
	});

	it.each([
		['disabled in Fleet', 'disabled'],
		['not connected', null]
	])('waits while this computer is %s, and is told once a heartbeat says it is online', async (_case, before) => {
		let platformStatus: string | null = before;
		const tellPlatform = vi.fn().mockResolvedValue(undefined);
		const { pause, config } = setup(tellPlatform, () => platformStatus);
		await pause.record(true);
		await pause.retry();
		expect(config()?.paused).toBe(true);
		expect(tellPlatform).not.toHaveBeenCalled();

		platformStatus = 'online';
		await pause.retry();
		expect(tellPlatform.mock.calls).toEqual([[true]]);
	});
});

describe('the node config file', () => {
	it('keeps both of two changes made together', async () => {
		const { file, config } = setup(async () => undefined);
		await Promise.all([
			file.change((current) => ({ ...current, paused: true })),
			file.change((current) => ({ ...current, apiUrl: 'http://127.0.0.1:3101' }))
		]);
		expect(config()).toMatchObject({ paused: true, apiUrl: 'http://127.0.0.1:3101' });
	});

	it('goes on after a change that failed', async () => {
		const { file, config } = setup(async () => undefined);
		const failed = file.change(() => {
			throw new Error('refused');
		});
		await expect(failed).rejects.toThrow('refused');
		await file.change((current) => ({ ...current, paused: true }));
		expect(config()?.paused).toBe(true);
	});
});
