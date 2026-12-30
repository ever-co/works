import { describe, expect, it } from 'vitest';
import { pauseLanes, resumeLanes, type WorkLanes } from './work-lanes';

function lane(paused: boolean) {
	return {
		paused,
		async pause() {
			this.paused = true;
		},
		resume() {
			this.paused = false;
		}
	};
}

function connection(paused: boolean) {
	const worker = lane(paused);
	const attended = lane(paused);
	const management = lane(paused);
	const lanes: WorkLanes = { worker, attended: { worker: attended }, management: { worker: management } };
	const pausedLanes = () => [worker.paused, attended.paused, management.paused];
	return { lanes, pausedLanes };
}

describe('the lanes of a connection', () => {
	it('all take jobs again after a start that came back paused', () => {
		const { lanes, pausedLanes } = connection(true);
		resumeLanes(lanes, { finishesForReconnect: false });
		expect(pausedLanes()).toEqual([false, false, false]);
	});

	it('all stop asking for jobs when the work is paused', () => {
		const { lanes, pausedLanes } = connection(false);
		pauseLanes(lanes);
		expect(pausedLanes()).toEqual([true, true, true]);
	});

	it('keep the work on hold while its jobs finish before a reconnect', () => {
		const { lanes, pausedLanes } = connection(true);
		resumeLanes(lanes, { finishesForReconnect: true });
		expect(pausedLanes()).toEqual([true, false, false]);
	});

	it('may be missing: only what the owner allows has a lane', () => {
		expect(() => pauseLanes({})).not.toThrow();
		expect(() => resumeLanes({}, { finishesForReconnect: false })).not.toThrow();
	});
});
