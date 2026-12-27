import { logger } from '@trigger.dev/sdk';
import { DemoError } from '@ever-works/agent/demo';
import type { BackgroundCallState } from '@ever-works/agent/tasks';
import { TriggerInternalApiError } from '../services/trigger-internal-api.client';

/** How long the task waits between two asks. The API holds each ask open for a while itself. */
export const WATCH_INTERVAL_MS = 5_000;

const NOT_KNOWN_TO_THE_API = /Unknown remote target|Method not in allow-list/;

/**
 * Work that may outlast one internal request: ask the API until it says how it
 * ended. The first ask starts the work there.
 *
 * A lost answer costs one interval, because the work goes on without it. A
 * refusal ends the watch, and so does `watchUntil`, which the task sets before
 * its own `maxDuration`.
 */
export async function watchBackgroundCall<T>(
    ask: () => Promise<BackgroundCallState<T>>,
    watchUntil: number,
): Promise<T> {
    for (;;) {
        const isLastLook = Date.now() >= watchUntil;
        const state = await look(ask, isLastLook);
        if (state.status === 'done') return state.result;
        if (state.status === 'failed') throw new Error(state.message);
        if (isLastLook) {
            throw new Error(
                'The API is still at work and this run has no time left. A new attempt finds what it stores.',
            );
        }
        await sleep(WATCH_INTERVAL_MS);
    }
}

async function look<T>(
    ask: () => Promise<BackgroundCallState<T>>,
    isLastLook: boolean,
): Promise<BackgroundCallState<T>> {
    try {
        return await ask();
    } catch (error) {
        if (isOlderApi(error)) {
            throw new Error(
                `The API is older than this job worker, deploy the API first: ${error.message}`,
            );
        }
        if (isRefusal(error) || isLastLook) throw error;
        logger.warn('No answer from the API, asking again', {
            error: error instanceof Error ? error.message : String(error),
        });
        return { status: 'running' };
    }
}

function isOlderApi(error: unknown): error is TriggerInternalApiError {
    return error instanceof TriggerInternalApiError && NOT_KNOWN_TO_THE_API.test(error.message);
}

function isRefusal(error: unknown): boolean {
    if (error instanceof DemoError) return true;
    return error instanceof TriggerInternalApiError && error.status < 500;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
