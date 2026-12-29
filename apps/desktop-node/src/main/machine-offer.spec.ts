import { describe, expect, it, vi } from 'vitest';
import type { NodeConfig } from 'ever-works-node';
import { createMachineOffer, normalizeMachineOfferChange, toMachineOfferView } from './machine-offer';
import { createNodeConfigFile } from './node-config-file';

const ENROLLED: NodeConfig = {
	apiUrl: 'https://api.example.com',
	nodeId: 'node-1',
	secret: 'test-secret-of-a-test-node',
	kind: 'desktop-node',
	capabilities: ['os:windows', 'git'],
	capabilitySelection: ['os:windows', 'git', 'docker'],
	limits: { maxConcurrentJobs: 1, maxCpuPercent: null, maxMemoryMb: null, minFreeDiskBytes: 1_073_741_824 },
	heartbeatIntervalMs: 60_000,
	enrolledAt: '2026-12-28T10:00:00.000Z'
};

const DETECTED = ['os:windows', 'git', 'browser'];

function setup(options: { enrolled?: boolean; running?: number | null; detect?: () => Promise<string[]> } = {}) {
	let stored: NodeConfig | null = options.enrolled === false ? null : { ...ENROLLED };
	const save = vi.fn(async (config: NodeConfig) => {
		stored = config;
	});
	const reconnect = vi.fn(() => options.running ?? null);
	const keep = vi.fn();
	const offer = createMachineOffer({
		file: createNodeConfigFile({ load: async () => stored, save }),
		config: () => stored,
		detect: options.detect ?? (async () => DETECTED),
		keep,
		reconnect,
		logger: { info: vi.fn(), warn: vi.fn() }
	});
	return { offer, save, keep, reconnect, config: () => stored };
}

describe('what this computer offers', () => {
	it('shows what is found now, and what was chosen before but is missing', () => {
		expect(toMachineOfferView(ENROLLED, DETECTED)).toEqual({
			limits: { maxConcurrentJobs: 1, maxCpuPercent: null, maxMemoryMb: null },
			capabilities: [
				{ tag: 'git', offered: true, found: true },
				{ tag: 'browser', offered: false, found: true },
				{ tag: 'docker', offered: true, found: false }
			],
			alwaysReported: ['os:windows']
		});
		const withoutChoice = toMachineOfferView({}, DETECTED);
		expect(withoutChoice.capabilities.every((capability) => capability.offered)).toBe(true);
	});

	it('raises the jobs at once on the same enrollment, and keeps the free disk floor', async () => {
		const { offer, config, keep, reconnect } = setup({ running: 2 });
		const outcome = await offer.change({ limits: { maxConcurrentJobs: 3 } });
		expect(config()).toEqual({ ...ENROLLED, limits: { ...ENROLLED.limits, maxConcurrentJobs: 3 } });
		expect(keep).toHaveBeenCalledWith(config());
		expect(reconnect).toHaveBeenCalledTimes(1);
		expect(outcome).toMatchObject({ ok: true, jobsToFinish: 2, offer: { limits: { maxConcurrentJobs: 3 } } });
	});

	it('offers a tool that was installed after the enrollment', async () => {
		const { offer, config } = setup();
		await offer.view();
		await offer.change({ capabilities: ['git', 'browser'] });
		expect(config()?.capabilitySelection).toEqual(['git', 'browser']);
		expect(config()?.capabilities).toEqual(['os:windows', 'git', 'browser']);
		expect(config()?.limits).toEqual(ENROLLED.limits);
	});

	it('keeps only numbers and tags from the window, and never a tag that is no choice', () => {
		const request = {
			limits: { maxConcurrentJobs: '9', maxCpuPercent: null, minFreeDiskBytes: 0 },
			capabilities: ['git', 7, 'os:linux'],
			secret: 'x'
		};
		expect(normalizeMachineOfferChange(request)).toEqual({
			limits: { maxCpuPercent: null },
			capabilities: ['git']
		});
		expect(normalizeMachineOfferChange('nonsense')).toEqual({});
	});

	it('saves and reconnects nothing when there is no change or no enrollment', async () => {
		const enrolled = setup();
		expect((await enrolled.offer.change({})).ok).toBe(false);
		expect(enrolled.save).not.toHaveBeenCalled();

		const gone = setup({ enrolled: false });
		expect((await gone.offer.change({ limits: { maxConcurrentJobs: 2 } })).ok).toBe(false);
		expect(gone.reconnect).not.toHaveBeenCalled();
	});

	it('still lets the limits be changed when the capabilities cannot be looked for', async () => {
		const failing = setup({
			detect: async () => {
				throw new Error('no shell');
			}
		});
		const view = await failing.offer.view();
		expect(view.capabilities.map((capability) => capability.tag)).toEqual(['git', 'docker']);
		expect((await failing.offer.change({ limits: { maxCpuPercent: 80 } })).ok).toBe(true);
	});
});
