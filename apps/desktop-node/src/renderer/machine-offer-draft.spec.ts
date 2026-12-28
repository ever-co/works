import { describe, expect, it } from 'vitest';
import type { DesktopMachineOfferView } from '../shared/ipc-contract';
import {
	describeSavedOffer,
	hasMachineOfferChange,
	machineOfferChange,
	machineOfferProblems,
	toMachineOfferDraft,
	toggleOfferedTag
} from './machine-offer-draft';

const OFFER: DesktopMachineOfferView = {
	limits: { maxConcurrentJobs: 1, maxCpuPercent: null, maxMemoryMb: 8192 },
	capabilities: [
		{ tag: 'git', offered: true, found: true },
		{ tag: 'browser', offered: false, found: true }
	],
	alwaysReported: ['os:windows']
};

describe('the form of what this computer offers', () => {
	it('sends only what the owner changed', () => {
		const draft = toMachineOfferDraft(OFFER);
		expect(hasMachineOfferChange(machineOfferChange(OFFER, draft))).toBe(false);

		expect(machineOfferChange(OFFER, { ...draft, jobs: '3' })).toEqual({
			limits: { maxConcurrentJobs: 3, maxCpuPercent: null, maxMemoryMb: 8192 }
		});
		expect(machineOfferChange(OFFER, toggleOfferedTag(draft, 'browser'))).toEqual({
			capabilities: ['git', 'browser']
		});
		const switchedTwice = toggleOfferedTag(toggleOfferedTag(draft, 'git'), 'git');
		expect(machineOfferChange(OFFER, switchedTwice)).toEqual({});
	});

	it('names each number that has to be corrected', () => {
		const draft = toMachineOfferDraft(OFFER);
		expect(machineOfferProblems(draft)).toEqual([]);
		const wrong = { ...draft, jobs: '', cpuLimited: true, cpu: '101', memory: '12.5' };
		const problems = machineOfferProblems(wrong);
		expect(problems).toHaveLength(3);
		expect(problems[0]).toContain('from 1 to 16');
		expect(machineOfferProblems({ ...wrong, jobs: '2', cpuLimited: false, memoryLimited: false })).toEqual([]);
	});

	it('says when a saved change starts to count', () => {
		expect(describeSavedOffer({ ok: true, jobsToFinish: null })).toContain('next time');
		expect(describeSavedOffer({ ok: true, jobsToFinish: 0 })).toContain('reconnects now');
		expect(describeSavedOffer({ ok: true, jobsToFinish: 2 })).toContain('The 2 jobs that run now finish first');
	});
});
