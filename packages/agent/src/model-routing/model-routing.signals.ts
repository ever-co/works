/**
 * Model accounts (AW-16) — reading a provider error for what it says about the
 * ACCOUNT the call ran on, as opposed to the request it carried.
 *
 * Pure, no I/O. Deliberately narrow: the HTTP status on the error (as
 * `status`, `statusCode`, `response.status` or `cause.status`) decides, helped
 * by the provider's own error code where one status means two things. A network
 * failure, a timeout, a malformed request or a refused text says nothing about
 * the account, and treating it as if it did would take working accounts out of
 * service.
 */

/** What stopped an account: its key, its money, or too many requests on it. */
export type AccountRefusalReason = 'credential' | 'balance' | 'rate_limited';

export interface AccountRefusal {
    readonly reason: AccountRefusalReason;
    /** How long the provider asked to wait, when it said. */
    readonly retryAfterMs: number | null;
}

const MINUTE_MS = 60_000;
const DEFAULT_COOLDOWN_MS = MINUTE_MS;
const LONGEST_COOLDOWN_MS = 30 * MINUTE_MS;

const BALANCE_CODES = new Set(['insufficient_quota', 'billing_error', 'insufficient_credits']);
/** Statuses some providers also use for an account without money. */
const BALANCE_STATUSES = new Set([400, 403, 429]);
const BALANCE_WORDS = /credit balance is too low|insufficient[ _](quota|credits?|balance|funds)/i;
/** A few providers answer 400, a wrong request, for a key they don't know. */
const KEY_WORDS =
    /\b(invalid|incorrect|expired) api[ _]?key|api[ _]?key (not valid|is invalid|expired)/i;
const CONTENT_WORDS = /\b(flagged|moderation|content[ _-]?(policy|filter|management))/i;

interface ProviderErrorShape {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    type?: unknown;
    message?: unknown;
    headers?: unknown;
    error?: unknown;
    response?: { status?: unknown; headers?: unknown };
    cause?: unknown;
}

/** The provider refused this credential. */
export function isCredentialRejection(error: unknown): boolean {
    const status = statusOf(error);
    if (status === 401) return true;
    if (status === 400) return KEY_WORDS.test(textOf(error));
    return status === 403 && !isContentRefusal(error);
}

/** Why the provider refused the account, or null when the failure is about something else. */
export function accountRefusalOf(error: unknown): AccountRefusal | null {
    const reason = refusalReasonOf(error);
    if (!reason) return null;
    return { reason, retryAfterMs: retryAfterMsOf(error) };
}

/**
 * How long an account is passed over after a refusal: what the provider asked
 * for, else a minute; half an hour at most. An account without money is passed
 * over for the whole half hour, because waiting a minute does not refill it.
 */
export function accountCooldownMs(refusal: AccountRefusal): number {
    if (refusal.retryAfterMs !== null) {
        return Math.min(refusal.retryAfterMs, LONGEST_COOLDOWN_MS);
    }
    return refusal.reason === 'balance' ? LONGEST_COOLDOWN_MS : DEFAULT_COOLDOWN_MS;
}

function refusalReasonOf(error: unknown): AccountRefusalReason | null {
    if (isBalanceUsedUp(error)) return 'balance';
    if (isCredentialRejection(error)) return 'credential';
    if (statusOf(error) === 429) return 'rate_limited';
    return null;
}

function isBalanceUsedUp(error: unknown): boolean {
    const status = statusOf(error);
    if (status === 402) return true;
    if (status === null || !BALANCE_STATUSES.has(status)) return false;
    return (
        codesOf(error).some((code) => BALANCE_CODES.has(code)) || BALANCE_WORDS.test(textOf(error))
    );
}

/** A 403 for the text of the request, not for the key it was sent with. */
function isContentRefusal(error: unknown): boolean {
    return CONTENT_WORDS.test([...codesOf(error), textOf(error)].join(' '));
}

function statusOf(error: unknown, depth = 0): number | null {
    const candidate = shapeOf(error);
    if (!candidate || depth > 3) return null;
    for (const value of [candidate.status, candidate.statusCode, candidate.response?.status]) {
        if (typeof value === 'number') return value;
        if (typeof value === 'string' && /^\d{3}$/.test(value)) return Number(value);
    }
    return statusOf(candidate.cause, depth + 1);
}

/** The error, its body (`error`) and its causes: where providers put a code or a sentence. */
function layersOf(error: unknown, depth = 0): ProviderErrorShape[] {
    const candidate = shapeOf(error);
    if (!candidate || depth > 3) return [];
    return [
        candidate,
        ...layersOf(candidate.error, depth + 1),
        ...layersOf(candidate.cause, depth + 1),
    ];
}

function codesOf(error: unknown): string[] {
    return layersOf(error)
        .flatMap((layer) => [layer.code, layer.type])
        .filter((value): value is string => typeof value === 'string');
}

function textOf(error: unknown): string {
    return layersOf(error)
        .map((layer) => layer.message)
        .filter((value): value is string => typeof value === 'string')
        .join(' ');
}

function retryAfterMsOf(error: unknown): number | null {
    for (const layer of layersOf(error)) {
        const headers = layer.headers ?? layer.response?.headers;
        const milliseconds = Number(headerOf(headers, 'retry-after-ms') ?? Number.NaN);
        if (milliseconds > 0) return milliseconds;
        const stated = headerOf(headers, 'retry-after');
        const parsed = stated === null ? null : parseRetryAfter(stated);
        if (parsed !== null) return parsed;
    }
    return null;
}

/** `Retry-After` is a number of seconds or a date. */
function parseRetryAfter(value: string): number | null {
    const seconds = Number(value);
    const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
    return wait > 0 ? wait : null;
}

function headerOf(headers: unknown, name: string): string | null {
    if (!headers || typeof headers !== 'object') return null;
    const reader = headers as { get?: unknown };
    const value =
        typeof reader.get === 'function'
            ? (headers as Headers).get(name)
            : (headers as Record<string, unknown>)[name];
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function shapeOf(error: unknown): ProviderErrorShape | null {
    if (!error || typeof error !== 'object') return null;
    return error as ProviderErrorShape;
}
