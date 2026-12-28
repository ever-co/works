import type { NodeConfig } from 'ever-works-node';

/**
 * One door to `node-config.json` for everything the app changes in it: the pause, the limits, the
 * execution policy, a moved API address. Each of them reads the file, changes its own part and
 * saves it, one after another, so two changes made together never save over each other.
 */
export interface NodeConfigFile {
	/** The saved config, or null when this machine is not enrolled: then nothing is written. */
	change(edit: (current: NodeConfig) => NodeConfig): Promise<NodeConfig | null>;
	/** Run other work on the file, such as an enrollment or its removal, while no change runs. */
	alone<T>(work: () => Promise<T>): Promise<T>;
}

export function createNodeConfigFile(file: {
	load(): Promise<NodeConfig | null>;
	save(config: NodeConfig): Promise<void>;
}): NodeConfigFile {
	let previous: Promise<unknown> = Promise.resolve();

	const alone = <T>(work: () => Promise<T>): Promise<T> => {
		const next = previous.then(work);
		previous = next.catch(() => undefined);
		return next;
	};

	return {
		alone,
		change: (edit) =>
			alone(async () => {
				const current = await file.load();
				if (!current) {
					return null;
				}
				const changed = edit(current);
				await file.save(changed);
				return changed;
			})
	};
}
