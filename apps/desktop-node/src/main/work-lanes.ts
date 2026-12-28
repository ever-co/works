/** One kind of work that asks the platform for jobs of its own. */
interface Lane {
	pause(): Promise<void>;
	resume(): void;
}

/** The lanes of a connection. Live views and the jobs that manage this computer run beside the work. */
export interface WorkLanes {
	worker?: Lane;
	attended?: { worker: Lane };
	management?: { worker: Lane };
}

/** No lane asks for a new job; what runs now finishes. The platform refuses all of them while paused. */
export function pauseLanes(lanes: WorkLanes): void {
	void lanes.worker?.pause();
	void lanes.attended?.worker.pause();
	void lanes.management?.worker.pause();
}

/**
 * Every lane asks for jobs again: a connection that started paused holds all of them. The work lane
 * stays on hold while its jobs finish before a reconnect.
 */
export function resumeLanes(lanes: WorkLanes, options: { finishesForReconnect: boolean }): void {
	if (!options.finishesForReconnect) {
		lanes.worker?.resume();
	}
	lanes.attended?.worker.resume();
	lanes.management?.worker.resume();
}
