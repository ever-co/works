import { Inject, Injectable, Logger } from '@nestjs/common';
import { CACHE_MANAGER, Cache, DistributedTaskLockService } from '@ever-works/agent/cache';
import type { BackgroundCallState } from '@ever-works/agent/tasks';
import { redactErrorText } from '@ever-works/agent/utils';

/** How long one ask may hold the request open: well inside the worker's own deadline (45 s). */
const ANSWER_WITHIN_MS = 20_000;

/** Renewed while the work runs. After a restart of the API, the next ask starts it anew this late. */
const LOCK_TTL_MS = 2 * 60_000;

/** How long an outcome can still be asked for: longer than any job watches a call. */
const OUTCOME_TTL_MS = 60 * 60_000;

const RUNNING = { status: 'running' } as const;

export interface BackgroundCall<T> {
    /** One attempt of one job run. The outcome is kept for whoever asks with this id. */
    readonly callId: string;
    /** What must not run twice at a time, on any API process. */
    readonly lockKey: string;
    readonly run: () => Promise<T>;
}

/**
 * Work a job worker asks the API for that may outlast the request: the first
 * ask starts it, and every ask answers how it stands. Lock and outcome lie in
 * the database, so any API process can answer, and work lost to a restart is
 * started again by the next ask.
 */
@Injectable()
export class BackgroundCallService {
    private readonly logger = new Logger(BackgroundCallService.name);

    constructor(
        private readonly locks: DistributedTaskLockService,
        @Inject(CACHE_MANAGER) private readonly cache: Cache,
    ) {}

    async ask<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        const settled = await this.outcomeOf(call);
        if (settled) return settled;

        const work = this.startUnlessRunning(call);
        // Heard by nobody once this request is answered.
        work.catch((error: unknown) => {
            this.logger.warn(`Background call ${call.lockKey} was lost: ${messageOf(error)}`);
        });
        return this.withinTheRequest(work);
    }

    private async startUnlessRunning<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        const { acquired, result } = await this.locks.runExclusive(
            call.lockKey,
            () => this.settle(call),
            { ttlMs: LOCK_TTL_MS },
        );
        if (!acquired || !result) return RUNNING;
        return result;
    }

    private async settle<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        // The run this ask waited for may have ended between its first look and the lock.
        const settled = await this.outcomeOf(call);
        if (settled) return settled;

        const outcome = await this.outcomeOfRun(call);
        await this.cache.set(outcomeKey(call), outcome, OUTCOME_TTL_MS);
        return outcome;
    }

    private async outcomeOfRun<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        try {
            return { status: 'done', result: await call.run() };
        } catch (error) {
            this.logger.warn(`Background call ${call.lockKey} failed: ${messageOf(error)}`);
            return { status: 'failed', message: messageOf(error) };
        }
    }

    private async outcomeOf<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T> | null> {
        const outcome = await this.cache.get<BackgroundCallState<T>>(outcomeKey(call));
        return outcome ?? null;
    }

    private async withinTheRequest<T>(
        work: Promise<BackgroundCallState<T>>,
    ): Promise<BackgroundCallState<T>> {
        let timer: NodeJS.Timeout | undefined;
        const deadline = new Promise<BackgroundCallState<T>>((resolve) => {
            timer = setTimeout(() => resolve(RUNNING), ANSWER_WITHIN_MS);
        });
        try {
            return await Promise.race([work, deadline]);
        } finally {
            clearTimeout(timer);
        }
    }
}

function outcomeKey(call: BackgroundCall<unknown>): string {
    return `background-call:${call.lockKey}:${call.callId}`;
}

/** For the log, the cache and the worker's own log: a provider may echo the key it refused. */
function messageOf(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return redactErrorText(message);
}
