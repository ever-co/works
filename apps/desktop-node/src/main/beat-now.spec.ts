import { describe, expect, it, vi } from 'vitest';
import { HeartbeatLoop, type HeartbeatLoopOptions } from 'ever-works-node';
import { createBeatNow } from './beat-now';

/** Keeps the planned heartbeats, so a second one planned beside the first is visible. */
function plannedBeats() {
	const planned = new Set<object>();
	return {
		planned,
		scheduler: {
			setTimeout: () => {
				const handle = {};
				planned.add(handle);
				return handle;
			},
			clearTimeout: (handle: unknown) => {
				planned.delete(handle as object);
			}
		}
	};
}

function connect() {
	const { planned, scheduler } = plannedBeats();
	const heartbeat = vi.fn(async () => ({ node: { id: 'node-1', status: 'paused' } }));
	const loop = new HeartbeatLoop({
		client: { heartbeat } as unknown as HeartbeatLoopOptions['client'],
		nodeId: 'node-1',
		secret: 'test-secret-of-a-test-node',
		describe: async () => ({ platform: 'linux', version: '0.1.0', capabilities: [] }),
		scheduler
	});
	return { loop, heartbeat, planned };
}

describe('one heartbeat now', () => {
	it('leaves one next heartbeat planned after two that were asked for while one was on its way', async () => {
		const { loop, heartbeat, planned } = connect();
		const connection = { loop };
		const beatNow = createBeatNow(() => connection);
		void loop.start();
		await Promise.all([beatNow(), beatNow()]);
		expect(heartbeat).toHaveBeenCalledTimes(3);
		expect(planned.size).toBe(1);
	});

	it('is not sent for a connection that is gone', async () => {
		const { loop, heartbeat } = connect();
		await loop.start();
		let connection: { loop: HeartbeatLoop } | null = { loop };
		const beatNow = createBeatNow(() => connection);
		const asked = beatNow();
		connection = null;
		await asked;
		await beatNow();
		expect(heartbeat).toHaveBeenCalledTimes(1);
	});
});
