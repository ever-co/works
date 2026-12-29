/**
 * A pause that lasts: it is saved with the enrollment, so a restart of the app or the computer
 * comes back paused, and the platform is told, the same way as by `ever-works-node pause`.
 */

export interface PauseRecordDeps {
	/** Keep the choice in the node config. */
	save(paused: boolean): Promise<void>;
	/** `POST /api/fleet/pause` with this node's own credential. */
	tellPlatform(paused: boolean): Promise<void>;
	/** This node's status in the answer to the last accepted heartbeat; null while there is none. */
	platformStatus(): string | null;
	logger: { warn(message: string): void; redact(message: string): string };
}

export interface PauseRecord {
	/** Never rejects: what could not be saved or told is in the log. */
	record(paused: boolean): Promise<void>;
	/** After an accepted heartbeat: tell the platform what it could not be told before. */
	retry(): Promise<void>;
	/** The app starts with a saved pause, which the platform may not have heard of before the restart. */
	startPaused(): void;
	/** The enrollment is gone or replaced: what waits belongs to the old one. */
	forget(): void;
}

function describeChoice(paused: boolean): string {
	if (paused) {
		return 'paused';
	}
	return 'resumed';
}

/** "Paused" would replace "disabled" in Fleet, so a pause is only sent once a heartbeat says it may be. */
function assertPauseMayBeSent(platformStatus: string | null): void {
	if (platformStatus === null) {
		throw new Error('this computer is not connected');
	}
	if (platformStatus === 'disabled') {
		throw new Error('this computer is disabled in Fleet');
	}
}

export function createPauseRecord(deps: PauseRecordDeps): PauseRecord {
	let previous: Promise<void> = Promise.resolve();
	/** Counts the presses: only the newest one is saved and sent. */
	let newest = 0;
	let untold: boolean | null = null;

	const inTurn = (work: () => Promise<void>): Promise<void> => {
		previous = previous.then(work);
		return previous;
	};

	const reason = (error: unknown): string => {
		const message = error instanceof Error ? error.message : String(error);
		return deps.logger.redact(message);
	};

	const save = async (paused: boolean): Promise<void> => {
		try {
			await deps.save(paused);
		} catch (error) {
			deps.logger.warn(
				`Could not save that work is ${describeChoice(paused)}: ${reason(error)}. ` +
					'It holds until this app restarts; then the last saved choice counts.'
			);
		}
	};

	/** The error when the platform could not be told; the choice then waits for `retry`. */
	const tell = async (paused: boolean, press: number): Promise<unknown> => {
		try {
			if (paused) {
				assertPauseMayBeSent(deps.platformStatus());
			}
			await deps.tellPlatform(paused);
			return null;
		} catch (error) {
			if (press === newest) {
				untold = paused;
			}
			return error;
		}
	};

	return {
		record: (paused) => {
			newest += 1;
			untold = null;
			const press = newest;
			return inTurn(async () => {
				if (press !== newest) {
					return;
				}
				await save(paused);
				if (press !== newest) {
					return;
				}
				const refusal = await tell(paused, press);
				if (refusal !== null) {
					deps.logger.warn(
						`Could not tell the platform that work is ${describeChoice(paused)}: ${reason(refusal)}. ` +
							'This computer tells it again after its next heartbeat.'
					);
				}
			});
		},
		retry: () => {
			if (untold === null) {
				return previous;
			}
			const paused = untold;
			const press = newest;
			untold = null;
			return inTurn(async () => {
				if (press !== newest) {
					return;
				}
				const alreadyKnown = paused && deps.platformStatus() === 'paused';
				if (!alreadyKnown) {
					await tell(paused, press);
				}
			});
		},
		startPaused: () => {
			untold = true;
		},
		forget: () => {
			newest += 1;
			untold = null;
		}
	};
}
