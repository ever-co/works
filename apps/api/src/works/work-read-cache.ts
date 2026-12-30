import { randomUUID } from 'node:crypto';
import type { Cache } from '@ever-works/agent/cache';
import {
    WORK_CACHE_TTL_MS,
    getWorkFreshReadsCacheKey,
    getWorkReadAgainCacheKey,
} from './work-cache.constants';

/** `unavailable`: the repository could not be read, so the empty answer says nothing about it. */
type WorkAnswer = object & { unavailable?: boolean };

interface WorkRead<T extends WorkAnswer> {
    workId: string;
    cacheKey: string;
    read: () => Promise<T>;
    /** Throws for a person who may no longer view the Work. */
    ensureCanView: () => Promise<unknown>;
}

class UnavailableAnswer extends Error {
    constructor(readonly answer: WorkAnswer) {
        super('The repository of the Work could not be read');
    }
}

/**
 * For a change that may have reached the data repository, also when a later step of the save failed.
 * The copies stay, because they are the best there is while the repository can't be read, but the
 * next read of each one asks again.
 */
export async function askForFreshReads(cache: Cache, workId: string): Promise<void> {
    await cache.set(getWorkFreshReadsCacheKey(workId), randomUUID(), WORK_CACHE_TTL_MS);
}

/** Keeps an answer for later reads, unless the repository could not be read for it. */
export async function keepWorkAnswer(
    cache: Cache,
    cacheKey: string,
    answer: WorkAnswer,
): Promise<void> {
    if (answer.unavailable) return;
    await cache.set(cacheKey, answer, WORK_CACHE_TTL_MS);
}

export async function readWorkThroughCache<T extends WorkAnswer>(
    cache: Cache,
    request: WorkRead<T>,
): Promise<T> {
    const changeId = await cache.get<string>(getWorkFreshReadsCacheKey(request.workId));
    if (!changeId) return readOnce(cache, request);

    const readAgainAfter = await cache.get<string>(getWorkReadAgainCacheKey(request.cacheKey));
    if (readAgainAfter === changeId) return readOnce(cache, request);

    return readAgain(cache, request, changeId);
}

async function readOnce<T extends WorkAnswer>(cache: Cache, request: WorkRead<T>): Promise<T> {
    try {
        return await cache.wrap(
            request.cacheKey,
            async () => {
                const answer = await request.read();
                // `wrap` keeps whatever is returned, and only an error is not kept.
                if (answer.unavailable) throw new UnavailableAnswer(answer);
                return answer;
            },
            WORK_CACHE_TTL_MS,
        );
    } catch (error) {
        if (error instanceof UnavailableAnswer) return error.answer as T;
        throw error;
    }
}

async function readAgain<T extends WorkAnswer>(
    cache: Cache,
    request: WorkRead<T>,
    changeId: string,
): Promise<T> {
    let answer: T;
    try {
        answer = await request.read();
    } catch (error) {
        const copy = await cache.get<T>(request.cacheKey);
        if (!copy) throw error;
        await request.ensureCanView();
        return copy;
    }
    if (answer.unavailable) {
        const copy = await cache.get<T>(request.cacheKey);
        return copy ?? answer;
    }
    await keepWorkAnswer(cache, request.cacheKey, answer);
    await cache.set(getWorkReadAgainCacheKey(request.cacheKey), changeId, WORK_CACHE_TTL_MS);
    return answer;
}
