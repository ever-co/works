import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { CACHE_MANAGER, Cache, DistributedTaskLockService } from '@ever-works/agent/cache';
import { DemoError } from '@ever-works/agent/demo';
import type { BackgroundCallFailure, BackgroundCallState } from '@ever-works/agent/tasks';
import { redactErrorText } from '@ever-works/agent/utils';

/** How long one ask may hold the request open: well inside the worker's own deadline (45 s). */
const ANSWER_WITHIN_MS = 20_000;

/** Renewed while the work runs. After a restart of the API, the next ask starts it anew this late. */
const LOCK_TTL_MS = 2 * 60_000;

/** How long an outcome can still be asked for: longer than any job watches a call. */
const OUTCOME_TTL_MS = 60 * 60_000;

/** The mark of work that may start once only. No lock lives longer than a day. */
const STARTED_TTL_MS = 24 * 60 * 60_000;

const STORE_ATTEMPTS = 3;
const STORE_AGAIN_AFTER_MS = 2_000;

const RUNNING = { status: 'running' } as const;

export interface BackgroundCall<T> {
    /** One attempt of one job run. The outcome is kept for whoever asks with this id. */
    readonly callId: string;
    /** What must not run twice at a time, on any API process. */
    readonly lockKey: string;
    readonly run: () => Promise<T>;
    /**
     * Whether work lost to a restart of the API starts again at the next ask, as it does
     * without this field. `false` for work that would spend money or act twice: the ask then
     * answers `lost`, and an ask with another id is told the id of the call that is at work.
     */
    readonly startsAgain?: boolean;
    /**
     * The name of what this work makes. A finished result is kept under it as well, so a job
     * that began again, and asks with an id of its own, gets the result instead of the work.
     * A failure is not kept: the job's next attempt may do better.
     */
    readonly resultKey?: string;
}

/**
 * Work a job worker asks the API for that may outlast the request: the first
 * ask starts it, and every ask answers how it stands. Lock and outcome lie in
 * the database, so any API process can answer, and work lost to a restart is
 * started again by the next ask, unless the call says that it must not be.
 */
@Injectable()
export class BackgroundCallService {
    private readonly logger = new Logger(BackgroundCallService.name);

    /** Outcomes the cache would not take. Only this process can still answer them. */
    private readonly unstored = new Map<string, BackgroundCallState<unknown>>();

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
        // Asked for hours, every few seconds: looking costs less than a refused lock.
        const isAtWork = startsOnce(call) && (await this.locks.isLocked(call.lockKey));
        if (isAtWork) return this.running(call);

        const { acquired, result } = await this.locks.runExclusive(
            call.lockKey,
            () => this.settle(call),
            { ttlMs: LOCK_TTL_MS },
        );
        if (!acquired || !result) return this.running(call);
        return result;
    }

    private async settle<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        // The run this ask waited for may have ended between its first look and the lock.
        const settled = await this.outcomeOf(call);
        if (settled) return settled;

        if (startsOnce(call)) {
            const isLost = await this.wasLeftUnfinished(call);
            if (isLost) return this.lost(call);
            await this.markStarted(call);
        }
        const outcome = await this.outcomeOfRun(call);
        const isStored = await this.keepOutcome(call, outcome);
        if (startsOnce(call) && isStored) await this.cache.del(startedKey(call));
        return outcome;
    }

    private async outcomeOfRun<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        try {
            return { status: 'done', result: await call.run() };
        } catch (error) {
            this.logger.warn(`Background call ${call.lockKey} failed: ${messageOf(error)}`);
            return failureOf(error);
        }
    }

    private async outcomeOf<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T> | null> {
        const own = await this.readOutcome<T>(outcomeKey(call.lockKey, call.callId));
        if (own || !call.resultKey) return own;
        return this.readOutcome<T>(outcomeKey(call.lockKey, call.resultKey));
    }

    private async readOutcome<T>(key: string): Promise<BackgroundCallState<T> | null> {
        const unstored = this.unstored.get(key) as BackgroundCallState<T> | undefined;
        if (unstored) return unstored;
        const outcome = await this.cache.get<BackgroundCallState<T>>(key);
        return outcome ?? null;
    }

    /** While the lock is still held, so that no other process takes the work for lost meanwhile. */
    private async keepOutcome<T>(
        call: BackgroundCall<T>,
        outcome: BackgroundCallState<T>,
    ): Promise<boolean> {
        const key = outcomeKey(call.lockKey, call.callId);
        for (let attempt = 1; attempt <= STORE_ATTEMPTS; attempt++) {
            const isStored = await this.store(key, outcome, OUTCOME_TTL_MS);
            if (isStored) {
                await this.keepForTheNextJob(call, outcome);
                return true;
            }
            await pause(STORE_AGAIN_AFTER_MS);
        }
        this.logger.warn(`The outcome of ${call.lockKey} is kept in this process only`);
        this.unstored.set(key, outcome);
        setTimeout(() => this.unstored.delete(key), OUTCOME_TTL_MS).unref?.();
        return false;
    }

    private async keepForTheNextJob<T>(
        call: BackgroundCall<T>,
        outcome: BackgroundCallState<T>,
    ): Promise<void> {
        if (!call.resultKey || outcome.status !== 'done') return;
        await this.store(outcomeKey(call.lockKey, call.resultKey), outcome, OUTCOME_TTL_MS);
    }

    /** The database cache swallows its own errors, so what was written is read back. */
    private async store(key: string, value: unknown, ttlMs: number): Promise<boolean> {
        try {
            await this.cache.set(key, value, ttlMs);
            const stored = await this.cache.get(key);
            return stored !== undefined && stored !== null;
        } catch {
            return false;
        }
    }

    /** Whether an earlier call took this work and nobody is left who does it. Asked under the lock. */
    private async wasLeftUnfinished(call: BackgroundCall<unknown>): Promise<boolean> {
        const starter = await this.cache.get<string>(startedKey(call));
        if (!starter) return false;
        const outcome = await this.outcomeOf({ ...call, callId: starter });
        return !outcome || outcome.status === 'lost';
    }

    private async lost<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        const outcome = { status: 'lost' } as const;
        this.logger.warn(`Background call ${call.lockKey} was lost to a restart of the API`);
        await this.store(outcomeKey(call.lockKey, call.callId), outcome, OUTCOME_TTL_MS);
        return outcome;
    }

    private async markStarted(call: BackgroundCall<unknown>): Promise<void> {
        const isMarked = await this.store(startedKey(call), call.callId, STARTED_TTL_MS);
        if (isMarked) return;
        throw new Error(`The start of ${call.lockKey} could not be written down`);
    }

    private async running<T>(call: BackgroundCall<T>): Promise<BackgroundCallState<T>> {
        if (!startsOnce(call)) return RUNNING;
        const starter = await this.cache.get<string>(startedKey(call));
        if (!starter || starter === call.callId) return RUNNING;
        const outcome = await this.outcomeOf({ ...call, callId: starter });
        // It has just ended, and this call may start as soon as the lock is free.
        if (outcome) return RUNNING;
        return { status: 'running', callId: starter };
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

function startsOnce(call: BackgroundCall<unknown>): boolean {
    return call.startsAgain === false;
}

function outcomeKey(lockKey: string, callId: string): string {
    return `background-call:${lockKey}:${callId}`;
}

function startedKey(call: BackgroundCall<unknown>): string {
    return `background-call-started:${call.lockKey}`;
}

function failureOf(error: unknown): BackgroundCallFailure {
    const failure: BackgroundCallFailure = { status: 'failed', message: messageOf(error) };
    if (error instanceof HttpException) return { ...failure, httpStatus: error.getStatus() };
    if (error instanceof DemoError) {
        const { httpStatus, code, retryAfterMs } = error;
        return { ...failure, httpStatus, code, retryAfterMs };
    }
    return failure;
}

/** For the log, the cache and the worker's own log: a provider may echo the key it refused. */
function messageOf(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return redactErrorText(message);
}

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
