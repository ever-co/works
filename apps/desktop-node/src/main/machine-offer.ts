import {
	applyCapabilitySelection,
	clampResourceLimits,
	isAlwaysAdvertisedCapability,
	normalizeCapabilities,
	selectableCapabilities,
	type NodeConfig
} from 'ever-works-node';
import {
	IpcChannels,
	type DesktopLimitsChange,
	type DesktopMachineOfferChange,
	type DesktopMachineOfferOutcome,
	type DesktopMachineOfferView
} from '../shared/ipc-contract';
import type { IpcHandleRegistry } from './execution-policy';
import type { NodeConfigFile } from './node-config-file';

/**
 * What this computer offers, changed after the enrollment: jobs at once, the CPU and memory limits
 * and the capabilities. The credential and the node stay the same, so Fleet keeps one entry.
 */

/** The window's view: the stored limits, and the capabilities found now with the ones chosen before. */
export function toMachineOfferView(
	config: Pick<NodeConfig, 'limits' | 'capabilitySelection'> | null,
	detected: readonly string[]
): DesktopMachineOfferView {
	const found = selectableCapabilities(detected);
	// No stored choice means that everything found is offered.
	const chosen = selectableCapabilities(config?.capabilitySelection ?? found);
	const notFound = chosen.filter((tag) => !found.includes(tag));
	const { maxConcurrentJobs, maxCpuPercent, maxMemoryMb } = clampResourceLimits(config?.limits);
	return {
		limits: { maxConcurrentJobs, maxCpuPercent, maxMemoryMb },
		capabilities: [...found, ...notFound].map((tag) => ({
			tag,
			offered: chosen.includes(tag),
			found: found.includes(tag)
		})),
		alwaysReported: detected.filter(isAlwaysAdvertisedCapability)
	};
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	return !Array.isArray(value);
}

function isLimit(value: unknown): value is number | null {
	return value === null || Number.isFinite(value);
}

function normalizeLimitsChange(value: unknown): DesktopLimitsChange {
	const change: DesktopLimitsChange = {};
	if (!isPlainRecord(value)) {
		return change;
	}
	const { maxConcurrentJobs, maxCpuPercent, maxMemoryMb } = value;
	if (typeof maxConcurrentJobs === 'number' && Number.isFinite(maxConcurrentJobs)) {
		change.maxConcurrentJobs = maxConcurrentJobs;
	}
	if (isLimit(maxCpuPercent)) {
		change.maxCpuPercent = maxCpuPercent;
	}
	if (isLimit(maxMemoryMb)) {
		change.maxMemoryMb = maxMemoryMb;
	}
	return change;
}

/** The renderer is not a trust boundary: only numbers for the three limits and text tags are kept. */
export function normalizeMachineOfferChange(value: unknown): DesktopMachineOfferChange {
	const change: DesktopMachineOfferChange = {};
	if (!isPlainRecord(value)) {
		return change;
	}
	const limits = normalizeLimitsChange(value.limits);
	if (Object.keys(limits).length > 0) {
		change.limits = limits;
	}
	if (Array.isArray(value.capabilities)) {
		const tags = value.capabilities.filter((tag): tag is string => typeof tag === 'string');
		change.capabilities = selectableCapabilities(normalizeCapabilities(tags));
	}
	return change;
}

/** The config with the change. What the window does not show, such as the free disk floor, stays. */
export function withMachineOffer(
	config: NodeConfig,
	change: DesktopMachineOfferChange,
	detected: readonly string[]
): NodeConfig {
	const next: NodeConfig = { ...config };
	if (change.limits) {
		next.limits = clampResourceLimits({ ...config.limits, ...change.limits });
	}
	if (change.capabilities) {
		next.capabilitySelection = change.capabilities;
		next.capabilities = applyCapabilitySelection(detected, change.capabilities);
	}
	return next;
}

export interface MachineOfferDeps {
	file: Pick<NodeConfigFile, 'change'>;
	/** The config the node uses now; null when this machine is not enrolled. */
	config(): NodeConfig | null;
	/** Every capability this computer has, without the owner's choice applied. */
	detect(): Promise<string[]>;
	/** Keep the saved config as the one the next connection uses. */
	keep(saved: NodeConfig): void;
	/**
	 * Reconnect with the saved config once the jobs running now have finished. Answers how many those
	 * are, or null when the node is not connected.
	 */
	reconnect(): number | null;
	logger: { info(message: string): void; warn(message: string): void };
}

export interface MachineOffer {
	view(): Promise<DesktopMachineOfferView>;
	change(request: unknown): Promise<DesktopMachineOfferOutcome>;
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	return String(error);
}

export function createMachineOffer(deps: MachineOfferDeps): MachineOffer {
	/** A failed detection must not lock the limits: the tags of the last enrollment or change stand in. */
	const detect = async (): Promise<string[]> => {
		try {
			return await deps.detect();
		} catch (error) {
			deps.logger.warn(`Could not look for the capabilities of this computer: ${errorMessage(error)}`);
			return deps.config()?.capabilities ?? [];
		}
	};
	/** What the window showed last; looking again takes seconds. */
	let detected: string[] | null = null;

	return {
		view: async () => {
			detected = await detect();
			return toMachineOfferView(deps.config(), detected);
		},
		change: async (request) => {
			const change = normalizeMachineOfferChange(request);
			if (Object.keys(change).length === 0) {
				return { ok: false, error: 'There is nothing to save: no limit and no capability was changed.' };
			}
			const known = detected ?? (await detect());
			let saved: NodeConfig | null;
			try {
				saved = await deps.file.change((current) => withMachineOffer(current, change, known));
			} catch (error) {
				deps.logger.warn(`Could not save what this computer offers: ${errorMessage(error)}`);
				return {
					ok: false,
					error: 'The change could not be saved, so nothing changed. The log below says why; try again.'
				};
			}
			if (!saved) {
				return { ok: false, error: 'Enroll this machine before changing what it offers.' };
			}
			deps.keep(saved);
			const offer = toMachineOfferView(saved, known);
			const offered = offer.capabilities.filter((capability) => capability.offered);
			const tags = offered.map((capability) => capability.tag);
			deps.logger.info(
				`This computer offers ${offer.limits.maxConcurrentJobs} job(s) at once and: ${tags.join(', ') || 'no optional capability'}`
			);
			return { ok: true, offer, jobsToFinish: deps.reconnect() };
		}
	};
}

export function registerMachineOfferIpc(ipc: IpcHandleRegistry, offer: MachineOffer): void {
	ipc.handle(IpcChannels.getMachineOffer, () => offer.view());
	ipc.handle(IpcChannels.setMachineOffer, (_event, request) => offer.change(request));
}
