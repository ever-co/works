import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import superjson from 'superjson';
import { config } from '@ever-works/agent/config';
import {
    WorkContextResponse,
    type BackgroundCallFailure,
    type BackgroundCallState,
} from '@ever-works/agent/tasks';
import { DEMO_WORKER_HEADER, DEMO_WORKER_HEADER_VALUE, DemoError } from '@ever-works/agent/demo';
import { demoErrorFromResponseBody } from '../demo-remote-error';

type SuperJsonEnvelope = { json: unknown; meta?: unknown };

type LongCallState = BackgroundCallState<SuperJsonEnvelope>;

interface RemoteCall {
    name: string;
    method: string;
    args: SuperJsonEnvelope;
}

/** What the worker remembers while it asks for one long step. */
interface AskedCall {
    callId: string;
    times: number;
    lastAnswerAt: number;
}

/** The API answered with an error. No answer at all (a timeout, no connection) is a plain `Error`. */
export class TriggerInternalApiError extends Error {
    constructor(
        readonly status: number,
        body: string,
    ) {
        super(`Trigger internal API request failed (${status}): ${body}`);
        this.name = 'TriggerInternalApiError';
    }
}

/**
 * Steps of an Agent's run that may take longer than one request (45 seconds). The API
 * starts them and answers at once when it can; else the worker asks again until they end.
 * Asking twice is harmless here: the API knows the call by its id and starts it once.
 */
const LONG_REMOTE_METHODS: ReadonlySet<string> = new Set<string>([
    'AgentRunService.execute',
    'TaskGateJudgeService.judge',
    'TaskGateRunnerService.runChecks',
    'TaskGateRunnerService.runPreChecks',
    'TaskWorkspaceService.finalizeRun',
    'TaskWorkspaceService.keepUnfinishedRun',
    'TaskWorkspaceService.provisionForRun',
]);

/** Between two asks. The first ask is held open for up to 20 seconds by the API itself. */
const ASK_AGAIN_AFTER_MS = 5_000;

/** A restart or an update of the API is over long before this. The work goes on meanwhile. */
const GIVE_UP_WITHOUT_ANSWER_MS = 5 * 60_000;

const SERVER_RESTARTED = 'The server restarted while the Agent was working.';

export interface RemoteCallOptions {
    /** Ends the asking for a long step. The step itself goes on in the API. */
    signal?: AbortSignal;
}

/**
 * Remote calls that are safe to re-issue after a transport failure.
 *
 * **The list is an ALLOW-list and the default is "do not retry."** Omitting a
 * method costs at most one lost retry; adding the wrong one silently doubles a
 * side effect in production, so the polarity is deliberate — when in doubt,
 * leave a method out.
 *
 * Why this exists: a transport failure tells the caller nothing about whether
 * the server ran the work. A client-side deadline does not cancel the API pod,
 * and neither does an nginx 504 or a Cloudflare 524 — the request keeps
 * executing on the other side while the worker gives up on it. Re-issuing the
 * call therefore starts a SECOND execution of work that is very likely already
 * running or already committed. For a pure read that is harmless; for a chat
 * post or a queued run it is a second one of them, which is exactly the case
 * this list exists to prevent.
 *
 * A call that is refused a retry here surfaces as a task failure, and
 * Trigger.dev may retry the whole task. That does not make a second execution
 * safe by itself: `markStarted` lets a run that is still `running` pass, so a
 * second attempt of the task meets the first one's work. For the long steps of
 * an Agent's run the API keeps the two apart, see `LONG_REMOTE_METHODS`.
 *
 * A method qualifies only if calling it twice is indistinguishable from
 * calling it once, and that property is STRUCTURAL (a CAS, a dedup key, or an
 * absolute-value SET) rather than incidental. Entries are grouped by which of
 * those two reasons applies. Note `AgentRunRepository.addTokens` is
 * deliberately absent while its sibling `updateTelemetry` is present: the
 * former accumulates, the latter overwrites.
 */
const RETRY_SAFE_REMOTE_METHODS: ReadonlySet<string> = new Set<string>([
    // ── Pure reads — no writes at all. ──────────────────────────────
    'AgentRepository.findById',
    'AgentRepository.findByIdAndUser',
    'AgentRunRepository.findById',
    'AgentRunRepository.findInFlightForAgent',
    'AgentRunRepository.findInFlightForTaskAgent',
    'AgentRunRepository.hasLaterClaim',
    'AgentRunRepository.hasLaterClaimInFlight',
    'AgentRunService.checkBudget',
    'AgentRunService.isRunBudgetReached',
    'TasksService.getOne',
    'WorkRepository.findById',
    // APW-06 §5.1 / T71 — the isolated App runtime worker's spec and Build
    // reads (`APP_DEPLOY_SPEC_SOURCE`, `APP_DEPLOY_BUILD_SOURCE`). `getEffectiveSpec`
    // answers the stored spec or reads `.works/works.yml` at a commit in memory
    // and never writes (its own docstring); `getBuild` is one `findOne` and
    // `listDeployableBuilds` one paged read (`AppBuildRepository.findPage`: a page
    // SELECT plus its COUNT, no writes).
    'AppSpecService.getEffectiveSpec',
    'AppDeployBuildSourceAdapter.getBuild',
    'AppDeployBuildSourceAdapter.listDeployableBuilds',

    // ── Writers whose idempotency is structural. ────────────────────
    // CAS on a non-terminal status: a second call matches zero rows.
    'AgentRunRepository.markCompleted',
    'AgentRunRepository.markFailed',
    'AgentRunRepository.markStarted',
    // Absolute-value SET of an explicit field whitelist; nothing accumulates.
    'AgentRunRepository.updateGateResults',
    'AgentRunRepository.updateTelemetry',
    'AgentRepository.releaseAfterRun',
    'AgentRepository.releaseAfterUncountedRun',
    // Pointer-CAS of the same (latestRunId, latestRunStatus) pair.
    'TaskRunDenormService.recordQueued',
    'TaskRunDenormService.recordStarted',
    'TaskRunDenormService.recordTerminal',
    // Dedup key with a pre-read plus a UNIQUE-violation re-read.
    'AgentEscalationService.record',
    // Per-user `daily:<userId>:<date>` idempotency key checked before the write.
    'CreditLedgerService.dispatchDailyGrants',
    // Three idempotent passes (`expiry:<entryId>`, `daily:<userId>:<date>`,
    // `grant:plan:<userId>:<monthStart>`), each checked before its write.
    'CreditsSweepService.runDailySweep',
    // Each row is sent once (`markSent`), and the provider de-duplicates on the identifier.
    'PaygService.flushPending',
    // Explicit already-marked guard (`isAlreadyMarkedFailed`) inside the method,
    // plus an absolute SET recomputed from the anchor. Nothing accumulates.
    'WorkScheduleService.markRunFailed',

    // ── DELIBERATELY ABSENT ─────────────────────────────────────────
    // `WorkScheduleService.markRunCompleted` was listed here until it was
    // found to be a re-billing hazard. It is NOT idempotent:
    //
    //   markRunCompleted -> UsageLedgerService.recordUsage
    //                    -> UsageLedgerRepository.record()      (plain INSERT)
    //                    -> BillingProvider.recordUsageCharge() (real charge)
    //
    // There is no already-completed guard (`isAlreadyMarkedFailed` is called
    // only from `markRunFailed`), no pre-read on `generationHistoryId`, and no
    // UNIQUE constraint on that column. So a 504 raised AFTER the API pod ran
    // the write — precisely the case a retry exists for, since nginx answers
    // 504 while the work continues server-side — inserted a SECOND ledger row
    // and charged a `billingMode: USAGE` customer twice for one generation.
    //
    // Per this file's own rule ("Omitting a method costs at most one lost
    // retry; adding the wrong one silently doubles a charge"), it is omitted.
    // A lost retry only leaves `nextRunAt` unadvanced, which the existing
    // schedule sweep (`SCHEDULE_STUCK_TIMEOUT_MINUTES`, default 180) already
    // recovers. Re-list it only once `recordUsage` deduplicates on
    // `generationHistoryId` behind a UNIQUE index.
]);

@Injectable()
export class TriggerInternalApiClient {
    private readonly logger = new Logger(TriggerInternalApiClient.name);
    private readonly baseUrl: string;
    private readonly secret: string;
    private readonly requestTimeoutMs: number;

    constructor() {
        this.baseUrl = config.trigger.getInternalBaseUrl() || '';
        this.secret = config.trigger.getInternalSecret() || '';
        this.requestTimeoutMs = config.trigger.getInternalRequestTimeoutMs();

        if (!this.baseUrl) {
            throw new Error('TRIGGER_INTERNAL_API_URL is not configured');
        }

        // The x-trigger-secret header and decrypted plugin-secret payloads transit this
        // connection. In production, refuse plaintext HTTP over UNTRUSTED (public) networks
        // so they can't leak on the wire. In-cluster service-to-service traffic (the
        // Kubernetes pod network) is exempt: it never leaves the cluster and TLS is
        // terminated at the ingress, so http://<svc>.<ns>.svc.cluster.local is plaintext by
        // design. Non-production (local dev) keeps working unchanged.
        if (
            process.env.NODE_ENV === 'production' &&
            !this.baseUrl.startsWith('https://') &&
            !TriggerInternalApiClient.isInClusterUrl(this.baseUrl)
        ) {
            throw new Error('TRIGGER_INTERNAL_API_URL must use HTTPS');
        }

        if (!this.secret) {
            throw new Error('TRIGGER_INTERNAL_SECRET is not configured');
        }
    }

    /**
     * True when the base URL targets an in-cluster / loopback host, where plaintext
     * http:// is acceptable because the traffic never leaves the trusted pod network:
     * Kubernetes service DNS (a bare single-label service name, *.svc, *.svc.cluster.local),
     * *.local, localhost/loopback, or an RFC1918 / link-local private IP. Public hosts
     * (always fully-qualified) still require https://.
     */
    private static isInClusterUrl(rawUrl: string): boolean {
        let host: string;
        try {
            host = new URL(rawUrl).hostname;
        } catch {
            return false;
        }
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
            return true;
        }
        if (
            host.endsWith('.svc') ||
            host.endsWith('.svc.cluster.local') ||
            host.endsWith('.local')
        ) {
            return true;
        }
        // A bare single-label hostname (no dot) can only be an in-cluster/local name;
        // public hosts are always fully-qualified.
        if (!host.includes('.')) {
            return true;
        }
        // RFC1918 / link-local private IPv4 ranges.
        if (
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
            /^169\.254\./.test(host)
        ) {
            return true;
        }
        return false;
    }

    async fetchWorkContext(workId: string, userId: string): Promise<WorkContextResponse> {
        const searchParams = new URLSearchParams({ userId });

        return this.request<WorkContextResponse>({
            method: 'GET',
            path: `/works/${workId}/context?${searchParams.toString()}`,
            // A read. Re-issuing it can only cost a duplicate query.
            retryable: true,
        });
    }

    /**
     * Forward a method call to a named injectable on the API side.
     * Args are passed as a SuperJSON envelope; the result is SuperJSON-deserialized.
     */
    async callRemote(
        name: string,
        method: string,
        args: SuperJsonEnvelope,
        options: RemoteCallOptions = {},
    ): Promise<unknown> {
        const call: RemoteCall = { name, method, args };
        const isLong = LONG_REMOTE_METHODS.has(`${name}.${method}`);
        if (!isLong) return this.callOnce(call);
        return this.callUntilItEnds(call, options.signal);
    }

    /** Start a long step in the API and ask for it until it ends, however long that takes. */
    private async callUntilItEnds(call: RemoteCall, signal?: AbortSignal): Promise<unknown> {
        const asked: AskedCall = { callId: randomUUID(), times: 0, lastAnswerAt: Date.now() };
        for (;;) {
            const state = await this.startOrAsk(call, asked);
            // Nothing ran: the API is older than this worker and does not know the route.
            if (!state) return this.callOnce(call);
            if (state.status === 'done') return superjson.deserialize(state.result as any);
            if (state.status === 'failed') throw errorOfFailure(state);
            if (state.status === 'lost') throw new Error(SERVER_RESTARTED);

            asked.callId = state.callId ?? asked.callId;
            await pause(ASK_AGAIN_AFTER_MS, signal);
            if (signal?.aborted) throw new Error('This step is no longer waited for');
        }
    }

    /**
     * One ask. An answer that got lost on the way costs one more ask and nothing else. Null
     * when the first ask finds no such route: later on that means an API in the middle of its
     * update, where the step may be at work on another server.
     */
    private async startOrAsk(call: RemoteCall, asked: AskedCall): Promise<LongCallState | null> {
        asked.times += 1;
        try {
            const state = await this.request<LongCallState>({
                method: 'POST',
                path: '/remote/start-or-ask',
                body: { ...call, callId: asked.callId },
                retryable: false,
            });
            asked.lastAnswerAt = Date.now();
            return state;
        } catch (error) {
            const isUnknownRoute = error instanceof TriggerInternalApiError && error.status === 404;
            if (isUnknownRoute && asked.times === 1) return null;

            const isRefused = !isUnknownRoute && isRefusal(error);
            const waitedMs = Date.now() - asked.lastAnswerAt;
            if (isRefused || waitedMs >= GIVE_UP_WITHOUT_ANSWER_MS) throw error;
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`No answer for ${call.name}.${call.method}, asking again: ${reason}`);
            return { status: 'running' };
        }
    }

    private async callOnce({ name, method, args }: RemoteCall): Promise<unknown> {
        const response = await this.request<{ result: SuperJsonEnvelope }>({
            method: 'POST',
            path: '/remote/call',
            body: { name, method, args },
            // Default-deny. Only a method explicitly declared re-issuable may
            // be retried — see `RETRY_SAFE_REMOTE_METHODS` for why an
            // unlisted method must fail through to the task-level retry.
            retryable: RETRY_SAFE_REMOTE_METHODS.has(`${name}.${method}`),
        });

        return response.result ? superjson.deserialize(response.result as any) : undefined;
    }

    private async request<T>({
        method,
        path,
        body,
        retryable,
    }: {
        method: string;
        path: string;
        body?: unknown;
        /**
         * Whether re-issuing this exact request is safe. `false` collapses the
         * loop to a single attempt — a transport failure then propagates to
         * the caller instead of being silently re-executed.
         */
        retryable: boolean;
    }): Promise<T> {
        const url = this.composeUrl(path);
        const maxRetries = retryable ? 3 : 0;
        const baseDelayMs = 500;

        const headers: Record<string, string> = {
            'content-type': 'application/json',
            'x-trigger-secret': this.secret,
        };
        // Platform demo mode — the DEMO drift handshake: a worker running with `DEMO` on says
        // so, and a demo API refuses every internal call that does not (a worker without
        // `DEMO=true` would make unmetered AI calls and unledgered repository creates). With
        // `DEMO` off the headers are exactly what they always were.
        if (config.demo.isEnabled()) {
            headers[DEMO_WORKER_HEADER] = DEMO_WORKER_HEADER_VALUE;
        }

        let lastError: Error | undefined;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            if (attempt > 0) {
                const delay = baseDelayMs * Math.pow(2, attempt - 1);
                await new Promise((resolve) => setTimeout(resolve, delay));
            }

            // One deadline per attempt, covering the response body as well as
            // the headers — a stalled body read hangs the worker just as
            // effectively as a stalled connect. `AbortController` +
            // `setTimeout` rather than `AbortSignal.timeout()`: the former is
            // driven by the suite's fake timers, the latter is not.
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
            timer.unref?.();

            try {
                let response: Response;

                try {
                    response = await fetch(url, {
                        method,
                        headers,
                        body: body ? JSON.stringify(body) : undefined,
                        signal: controller.signal,
                    });
                } catch (networkError) {
                    lastError = this.describeTransportFailure(networkError, controller.signal);

                    if (attempt < maxRetries) {
                        continue;
                    }

                    throw lastError;
                }

                if (response.ok) {
                    if (response.status === 204) {
                        return undefined as T;
                    }

                    const text = await response.text();

                    return text ? (JSON.parse(text) as T) : (undefined as T);
                }

                const text = await response.text();

                // Platform demo mode — a `DemoErrorFilter` answer (`{ code: 'DEMO_…' }`) is the
                // API's verdict, not a transport failure: rethrow it as the matching
                // `DemoError` (the facade's busy-wait and `instanceof` checks need the class)
                // and never re-issue it, whatever its status.
                const demoError = demoErrorFromResponseBody(text);
                if (demoError) {
                    throw demoError;
                }

                lastError = new TriggerInternalApiError(response.status, text);

                // Only retry on 5xx server errors. Note this branch is what
                // makes a proxy timeout retryable at all: nginx answers 504 and
                // Cloudflare answers 524, both of which are >= 500 even though
                // the work they timed out on is still running server-side. That
                // is why `retryable` has to gate the loop rather than the
                // status code alone.
                if (response.status < 500 || attempt >= maxRetries) {
                    throw lastError;
                }
            } finally {
                clearTimeout(timer);
            }
        }

        throw lastError ?? new Error('Trigger internal API request failed after retries');
    }

    /**
     * Turn a rejected `fetch` into the error the caller should see. An abort
     * raised by our own deadline is reported as a timeout naming the budget,
     * so an operator reading worker logs can tell "we gave up" apart from
     * "the network refused us". Everything else is passed through unchanged.
     */
    private describeTransportFailure(cause: unknown, signal: AbortSignal): Error {
        if (signal.aborted) {
            return new Error(
                `Trigger internal API request timed out after ${this.requestTimeoutMs}ms`,
            );
        }

        return cause instanceof Error ? cause : new Error(String(cause));
    }

    private composeUrl(path: string): string {
        const trimmedBase = this.baseUrl.endsWith('/') ? this.baseUrl.slice(0, -1) : this.baseUrl;
        const trimmedPath = path.startsWith('/') ? path.slice(1) : path;

        return `${trimmedBase}/${trimmedPath}`;
    }
}

/** The API said no. It would say so again. */
function isRefusal(error: unknown): boolean {
    if (error instanceof DemoError) return true;
    return error instanceof TriggerInternalApiError && error.status < 500;
}

/** The error an ordinary call of the same method would have thrown here. */
function errorOfFailure(failure: BackgroundCallFailure): Error {
    const demoError = demoErrorFromResponseBody(JSON.stringify(failure));
    return demoError ?? new TriggerInternalApiError(failure.httpStatus ?? 500, failure.message);
}

/** Wait, but not for a caller that is gone. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const end = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', end);
            resolve();
        };
        const timer = setTimeout(end, ms);
        signal?.addEventListener('abort', end);
    });
}
