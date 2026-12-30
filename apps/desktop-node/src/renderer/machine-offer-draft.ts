import {
	MAX_CONCURRENCY,
	MAX_CPU_CEILING,
	MIN_CONCURRENCY,
	MIN_CPU_CEILING,
	MIN_MEMORY_CEILING_MB,
	type DesktopMachineOfferChange,
	type DesktopMachineOfferOutcome,
	type DesktopMachineOfferView,
	type NodeResourceLimits
} from '../shared/ipc-contract';
import { limitsValid, normalizeLimits } from './wizard/steps';

/** What a limit starts with when it is switched on, the same values as in the setup wizard. */
const FIRST_CPU_LIMIT = '80';
const FIRST_MEMORY_LIMIT = '4096';

/** The form as typed. Numbers stay text until they are saved, so a half typed number is not corrected. */
export interface MachineOfferDraft {
	jobs: string;
	cpuLimited: boolean;
	cpu: string;
	memoryLimited: boolean;
	memory: string;
	offered: string[];
}

function offeredTags(offer: DesktopMachineOfferView): string[] {
	const offered = offer.capabilities.filter((capability) => capability.offered);
	return offered.map((capability) => capability.tag);
}

function limitText(limit: number | null, whenSwitchedOn: string): string {
	if (limit === null) {
		return whenSwitchedOn;
	}
	return String(limit);
}

export function toMachineOfferDraft(offer: DesktopMachineOfferView): MachineOfferDraft {
	const { maxConcurrentJobs, maxCpuPercent, maxMemoryMb } = offer.limits;
	return {
		jobs: String(maxConcurrentJobs),
		cpuLimited: maxCpuPercent !== null,
		cpu: limitText(maxCpuPercent, FIRST_CPU_LIMIT),
		memoryLimited: maxMemoryMb !== null,
		memory: limitText(maxMemoryMb, FIRST_MEMORY_LIMIT),
		offered: offeredTags(offer)
	};
}

export function toggleOfferedTag(draft: MachineOfferDraft, tag: string): MachineOfferDraft {
	const isOffered = draft.offered.includes(tag);
	if (isOffered) {
		return { ...draft, offered: draft.offered.filter((entry) => entry !== tag) };
	}
	return { ...draft, offered: [...draft.offered, tag] };
}

/** An empty field is no number, instead of the zero that `Number('')` gives. */
function typedNumber(text: string): number {
	const trimmed = text.trim();
	if (trimmed === '') {
		return Number.NaN;
	}
	return Number(trimmed);
}

function typedLimit(limited: boolean, text: string): number | null {
	if (!limited) {
		return null;
	}
	return typedNumber(text);
}

function draftLimits(draft: MachineOfferDraft): NodeResourceLimits {
	return {
		maxConcurrentJobs: typedNumber(draft.jobs),
		maxCpuPercent: typedLimit(draft.cpuLimited, draft.cpu),
		maxMemoryMb: typedLimit(draft.memoryLimited, draft.memory)
	};
}

/** What has to be corrected before the draft can be saved, by the same rules as the setup wizard. */
export function machineOfferProblems(draft: MachineOfferDraft): string[] {
	const typed = draftLimits(draft);
	if (limitsValid(typed)) {
		return [];
	}
	const accepted = normalizeLimits(typed);
	const problems: string[] = [];
	if (accepted.maxConcurrentJobs !== typed.maxConcurrentJobs) {
		problems.push(`Jobs at once: enter a whole number from ${MIN_CONCURRENCY} to ${MAX_CONCURRENCY}.`);
	}
	if (accepted.maxCpuPercent !== typed.maxCpuPercent) {
		problems.push(`CPU limit: enter a whole number from ${MIN_CPU_CEILING} to ${MAX_CPU_CEILING} percent.`);
	}
	if (accepted.maxMemoryMb !== typed.maxMemoryMb) {
		problems.push(`Memory limit: enter a whole number of at least ${MIN_MEMORY_CEILING_MB} MB.`);
	}
	return problems;
}

function sameTags(left: readonly string[], right: readonly string[]): boolean {
	if (left.length !== right.length) {
		return false;
	}
	return left.every((tag) => right.includes(tag));
}

/**
 * Only what differs from the stored offer. A computer without a stored choice offers everything it
 * finds, also later, and saving another limit must not turn that into a fixed list.
 */
export function machineOfferChange(
	offer: DesktopMachineOfferView,
	draft: MachineOfferDraft
): DesktopMachineOfferChange {
	const change: DesktopMachineOfferChange = {};
	const typed = draftLimits(draft);
	const sameJobs = typed.maxConcurrentJobs === offer.limits.maxConcurrentJobs;
	const sameCpu = typed.maxCpuPercent === offer.limits.maxCpuPercent;
	const sameMemory = typed.maxMemoryMb === offer.limits.maxMemoryMb;
	const sameLimits = sameJobs && sameCpu && sameMemory;
	if (!sameLimits) {
		change.limits = typed;
	}
	if (!sameTags(offeredTags(offer), draft.offered)) {
		change.capabilities = draft.offered;
	}
	return change;
}

export function hasMachineOfferChange(change: DesktopMachineOfferChange): boolean {
	return Object.keys(change).length > 0;
}

function describeRunningJobs(jobs: number): string {
	if (jobs === 1) {
		return 'The job that runs now finishes first';
	}
	return `The ${jobs} jobs that run now finish first`;
}

/** When a saved change starts to count. */
export function describeSavedOffer(outcome: DesktopMachineOfferOutcome): string {
	const jobs = outcome.jobsToFinish ?? null;
	if (jobs === null) {
		return 'Saved. It counts from the next time this computer connects.';
	}
	if (jobs === 0) {
		return 'Saved. This computer reconnects now with the new settings.';
	}
	const running = describeRunningJobs(jobs);
	return `Saved. ${running}, then this computer reconnects with the new settings. It takes no new work until then.`;
}
