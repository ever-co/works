/** No value could be loaded and none was loaded before. */
export class SnapshotUnavailableError extends Error {
    constructor() {
        super('snapshot unavailable');
        this.name = 'SnapshotUnavailableError';
    }
}

export interface RefreshingSnapshotOptions<T> {
    /** How long a loaded value is served before the next load. */
    ttlMs: number;
    /** After a FAILED load, how long before the next attempt. */
    retryMs: number;
    load: () => Promise<T>;
    /** Told about every failed load; `servingLastGood` says whether callers still got a value. */
    onLoadError?: (error: unknown, servingLastGood: boolean) => void;
    /** Milliseconds since the epoch (a test replaces it). */
    now?: () => number;
}

/**
 * One value kept in this process, reloaded at most once per `ttlMs`.
 *
 * - **Fresh**: the value is returned; nothing is loaded.
 * - **Expired**: ONE load starts and every caller that arrives while it runs
 *   awaits that same promise — a hundred concurrent requests are one query.
 * - **The load fails**: callers get the last good value, unchanged, when there
 *   is one, and {@link SnapshotUnavailableError} when there never was. The
 *   next attempt waits `retryMs`, so a database that is down is asked at most
 *   once per `retryMs`, not once per request.
 *
 * The time to live is counted from the moment a load FINISHES, so a slow
 * query is never started again the instant it returns.
 */
export class RefreshingSnapshot<T> {
    private current: { value: T } | null = null;
    private freshUntilMs = 0;
    private retryAtMs = 0;
    private inFlight: Promise<T> | null = null;

    constructor(private readonly options: RefreshingSnapshotOptions<T>) {}

    get(): Promise<T> {
        const now = this.now();
        if (this.current && now < this.freshUntilMs) return Promise.resolve(this.current.value);
        if (this.inFlight) return this.inFlight;
        if (now < this.retryAtMs) return this.lastGood();
        this.inFlight = this.refresh().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async refresh(): Promise<T> {
        let value: T;
        try {
            value = await this.options.load();
        } catch (error) {
            this.retryAtMs = this.now() + this.options.retryMs;
            this.options.onLoadError?.(error, this.current !== null);
            return this.lastGood();
        }
        this.current = { value };
        this.freshUntilMs = this.now() + this.options.ttlMs;
        return value;
    }

    private lastGood(): Promise<T> {
        return this.current
            ? Promise.resolve(this.current.value)
            : Promise.reject(new SnapshotUnavailableError());
    }

    private now(): number {
        return this.options.now ? this.options.now() : Date.now();
    }
}
