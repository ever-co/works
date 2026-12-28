/** The heartbeat of a connection, as far as one beat outside its rhythm needs it. */
interface BeatingConnection {
	loop: {
		settled(): Promise<void>;
		tick(): Promise<void>;
	};
}

/**
 * One heartbeat now, so the window and Fleet show at once what the platform just stored. Beats asked
 * for together run one after another: two at the same time would each plan the next one, and this
 * computer would send twice as many heartbeats until it connects again.
 */
export function createBeatNow(current: () => BeatingConnection | null): () => Promise<void> {
	let previous: Promise<void> = Promise.resolve();

	const beat = async (): Promise<void> => {
		const connection = current();
		if (!connection) {
			return;
		}
		await connection.loop.settled();
		if (current() === connection) {
			await connection.loop.tick();
		}
	};

	return () => {
		previous = previous.then(beat, beat);
		return previous;
	};
}
