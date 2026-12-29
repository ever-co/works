import 'server-only';
import { ALLOWED_REDIRECT_URLS, API_URL, ROUTES, WEB_URL } from '../constants';
import { headers } from 'next/headers';
import { getAuthAccessCookie } from '../auth/cookies';
import { getTranslations } from 'next-intl/server';
import {
    API_SCOPE_HEADER,
    BROWSER_WORKSPACE_SCOPE_HEADER,
    isOrganizationSlug,
    parseWorkspaceSelector,
    serializeWorkspaceScope,
    toApiScopeHeader,
    type WorkspaceScope,
} from '../workspace-scope';
import type { ActiveScopeResponse } from '@ever-works/contracts/api';
import { gitProviderErrorKey } from './git-provider-error';
import { isRequestLimit } from './request-limit';
import { demoErrorKey, demoErrorValues } from '../demo/demo-errors';
import { getDemoConfig } from '../feature-flags/demo';
import { accountRequiredKey } from '../anonymous/account-required';
import { gotNoAnswer, NoAnswerError } from '../no-answer-error';
import { failureTextKey, failureWithoutReason } from './answer-without-reason';
import { PAGE_LOCALE_HEADER, pageLocaleOf } from './page-locale';
import { signInBrowser } from './sign-in-browser';

export class ApiResponseError extends Error {
    constructor(
        message: string,
        public readonly statusCode: number,
        public readonly code?: string,
        public readonly details?: Record<string, unknown>,
        options?: ErrorOptions,
    ) {
        super(message, options);
        this.name = 'ApiResponseError';
    }
}

export async function handleServerError(error: unknown): Promise<never> {
    console.error('Server API Error:', error);
    const t = await getTranslations('api.errors');

    if (error instanceof Error) {
        if (error.message.includes('Unauthorized')) {
            throw new Error(t('unauthorized'));
        }

        throw new Error(t('serverError', { message: error.message }));
    }

    throw new Error(t('unexpected'));
}

// Security: `x-forwarded-host` / `x-forwarded-proto` are attacker-controlled
// (a client can send `x-forwarded-host: evil.com` directly, or a misconfigured
// proxy can pass it through). The resolved value is forwarded to the backend
// API as the `X-Frontend-URL` header on every server-side call, so an
// un-validated host enables host-header injection (open-redirect / phishing if
// the API ever uses it to build email/OAuth/redirect links). Only honor a
// forwarded host when it resolves to an allowlisted origin; otherwise fall back
// to the canonical `WEB_URL`. Host matching mirrors `isRelativeOrAllowedRedirectHost`
// in lib/auth/redirect.ts and lib/utils/url.ts (exact match + leading `*.` wildcard).
function isAllowedFrontendHost(hostname: string): boolean {
    const cleanHostname = hostname.toLowerCase();

    return ALLOWED_REDIRECT_URLS.some((allowed) => {
        const cleanAllowed = allowed
            .replace(/^https?:\/\//, '')
            .toLowerCase()
            .trim();

        if (cleanAllowed.startsWith('*.')) {
            const domain = cleanAllowed.slice(2);
            return cleanHostname !== domain && cleanHostname.endsWith('.' + domain);
        }

        return cleanHostname === cleanAllowed;
    });
}

export async function getFrontendUrl(): Promise<string> {
    const headersList = await headers();
    const host = headersList.get('x-forwarded-host') || headersList.get('host');
    // Security: constrain the protocol to http(s); never echo back an
    // attacker-supplied scheme (e.g. `x-forwarded-proto: file`).
    const protocol = headersList.get('x-forwarded-proto') === 'http' ? 'http' : 'https';

    if (host) {
        const candidate = `${protocol}://${host}`;

        // Security: validate the forwarded host against the allowlist before
        // trusting it; fall back to the canonical WEB_URL on any mismatch or
        // malformed value (the port is ignored, matching the allowlist logic
        // used across the auth redirect helpers).
        try {
            if (isAllowedFrontendHost(new URL(candidate).hostname)) {
                return candidate;
            }
        } catch {
            // malformed host — fall through to WEB_URL
        }
    }

    // Fallback to environment variable or localhost
    return WEB_URL;
}

interface ServerFetchOptions extends RequestInit {
    /** `true` hands over every answer as it came; `'when-ok'` throws for a failed one, like a plain read. */
    rawResponse?: boolean | 'when-ok';
    /** Public server routes outside the workspace proxy may opt into personal scope only. */
    publicRouteScope?: 'personal';
    /**
     * The Organization this request is about, for a page on which the person chooses one of theirs.
     * Left out, it is the one in the address of the page. The API checks the membership either way.
     */
    organizationSlug?: string;
    /**
     * Send this bearer token instead of the person's session cookie token. Only the in-app
     * assistant sets it, to a relay token minted from that same session (see
     * `lib/ai/tools/generated/relay-token.ts`); everything else leaves it unset and is unchanged.
     */
    authToken?: string;
    /**
     * This request leaves the person no change to look for although its method says so: a
     * sign-in, a search, a preview, an e-mail or a test message sent to them. When no answer
     * comes, they are only asked to try again. Leave it out when in doubt.
     */
    changesNothing?: boolean;
    /**
     * Refusal codes that are a normal answer to this question, like "this Work is no App". The
     * caller still gets the error, but the log is kept for what went wrong.
     */
    expectedCodes?: readonly string[];
}

const READING_METHODS = ['GET', 'HEAD'];

/**
 * A request that got no answer, as an error with a text for the person. A change may have been
 * made although its answer was lost, so that text asks to look first. Any other error stays as
 * it is.
 */
async function withNoAnswerText(
    error: unknown,
    method: string,
    changesNothing: boolean,
): Promise<unknown> {
    if (!gotNoAnswer(error)) return error;

    console.error(`The API did not answer (${method}):`, error);

    const t = await getTranslations('api.errors');
    if (changesNothing) return new NoAnswerError(t('noAnswer'), error);
    return new NoAnswerError(t('noAnswerToChange'), error);
}

function scopeOfRequest(
    requestHeaders: Pick<Headers, 'get'>,
    { publicRouteScope, organizationSlug }: ServerFetchOptions,
): WorkspaceScope {
    if (publicRouteScope === 'personal') return { kind: 'personal' };
    if (organizationSlug === undefined) {
        return parseWorkspaceSelector(requestHeaders.get(BROWSER_WORKSPACE_SCOPE_HEADER));
    }
    const chosen = serializeWorkspaceScope({ kind: 'organization', slug: organizationSlug });
    return parseWorkspaceSelector(chosen);
}

/**
 * Calls the API for the person of this request.
 *
 * @throws ApiResponseError when the API refuses, NoAnswerError when it does not answer.
 */
export async function serverFetch<T>(
    endpoint: string,
    { changesNothing, ...options }: ServerFetchOptions = {},
): Promise<T> {
    const method = (options.method ?? 'GET').toUpperCase();
    const isReading = READING_METHODS.includes(method);
    const leavesAllAsItIs = isReading || changesNothing === true;
    try {
        return await callApi<T>(endpoint, options, leavesAllAsItIs);
    } catch (error) {
        throw await withNoAnswerText(error, method, leavesAllAsItIs);
    }
}

async function callApi<T>(
    endpoint: string,
    options: Omit<ServerFetchOptions, 'changesNothing'>,
    changesNothing: boolean,
): Promise<T> {
    const requestHeaders = await headers();
    const {
        rawResponse,
        publicRouteScope,
        organizationSlug,
        authToken: credentialOverride,
        expectedCodes = [],
        ...fetchOptions
    } = options;
    const selectedScope = scopeOfRequest(requestHeaders, { publicRouteScope, organizationSlug });
    const frontendUrl = await getFrontendUrl();
    const pageLocale = pageLocaleOf(requestHeaders);
    const browser = signInBrowser(endpoint, requestHeaders);
    const t = await getTranslations('api.errors');

    const doFetch = async (authToken?: string) => {
        const reqHeaders = new Headers(fetchOptions.headers);
        if (!reqHeaders.has('Content-Type')) reqHeaders.set('Content-Type', 'application/json');
        reqHeaders.set('X-Frontend-URL', frontendUrl);
        reqHeaders.delete(BROWSER_WORKSPACE_SCOPE_HEADER);
        reqHeaders.set(API_SCOPE_HEADER, toApiScopeHeader(selectedScope));
        if (pageLocale) {
            reqHeaders.set(PAGE_LOCALE_HEADER, pageLocale);
        }
        if (browser) {
            reqHeaders.set('User-Agent', browser);
        }

        if (authToken) {
            reqHeaders.set('Authorization', `Bearer ${authToken}`);
        }

        return fetch(`${API_URL}${endpoint}`, {
            ...fetchOptions,
            headers: reqHeaders,
            cache: 'no-store',
            next: { revalidate: 0 },
        });
    };

    const token = credentialOverride ?? (await getAuthAccessCookie());
    const response = await doFetch(token);

    // Return raw response for streaming
    const isRawFailureWanted = rawResponse === true;
    const isAnswerWanted = response.ok || isRawFailureWanted;
    if (rawResponse && isAnswerWanted) {
        return response as T;
    }

    if (!response.ok) {
        let errorMessage: string | null = null;
        let errorCode: string | undefined;
        let errorDetails: Record<string, unknown> | undefined;
        try {
            const errorData = await response.json();
            const hasStructuredError =
                errorData &&
                typeof errorData === 'object' &&
                !Array.isArray(errorData) &&
                Object.keys(errorData).length > 0;

            if (hasStructuredError) {
                errorDetails = errorData as Record<string, unknown>;
            }

            // Only log unexpected errors — 404s are expected for missing resources
            const isExpected = response.status === 404 || expectedCodes.includes(errorData?.code);
            if (hasStructuredError && !isExpected) {
                console.error('API Error:', errorData);
            }

            if (errorData?.message) {
                errorMessage = Array.isArray(errorData.message)
                    ? errorData.message.join(', ')
                    : errorData.message;

                if (Array.isArray(errorData.errors) && errorData.errors.length > 0) {
                    errorMessage += ': ' + errorData.errors.join(', ');
                }
            } else if (errorData.error?.message) {
                errorMessage = errorData.error.message;
            } else if (typeof errorData.error === 'string') {
                errorMessage = errorData.error;
            } else if (!hasStructuredError) {
                errorMessage = `${response.status} ${response.statusText}`.trim();
            }

            if (typeof errorData?.code === 'string') {
                errorCode = errorData.code;
            } else if (typeof errorData?.error?.code === 'string') {
                errorCode = errorData.error.code;
            }
        } catch (e) {
            errorMessage = await response.text().catch(() => null);
            errorMessage = errorMessage?.trim() || null;
        }

        // Platform demo mode: the API's demo error codes read as a friendly message wherever an
        // action surfaces `error.message` (a toast), worded by which quota was hit and naming the
        // instance's sign-up host. Any other code is left exactly as it was.
        const demoKey = demoErrorKey(errorCode, errorDetails?.quotaScope);
        if (demoKey) {
            const { signUpUrl } = await getDemoConfig();
            errorMessage = (await getTranslations('demo.errors'))(
                demoKey,
                demoErrorValues(signUpUrl),
            );
        }

        // A temporary account reached something it must sign up for first.
        const accountKey = accountRequiredKey(errorCode, errorDetails?.action);
        if (accountKey) {
            errorMessage = (await getTranslations('anonymousAccount.required'))(accountKey);
        }

        const gitProviderKey = gitProviderErrorKey(errorDetails?.error);
        if (gitProviderKey) {
            errorMessage = (await getTranslations('dashboard.gitProvider'))(gitProviderKey);
        }

        if (isRequestLimit(response.status, errorMessage)) {
            const tErrors = await getTranslations('anonymousAccount.save.errors');
            errorMessage = tErrors('tooManyAttempts');
        }

        // Handle authentication errors
        if (response.status === 401) {
            throw new ApiResponseError(
                errorMessage || t('unauthorizedLogin'),
                response.status,
                errorCode,
                errorDetails,
            );
        }

        // Handle forbidden errors
        if (response.status === 403) {
            throw new ApiResponseError(
                errorMessage || t('forbidden'),
                response.status,
                errorCode,
                errorDetails,
            );
        }

        const apiErro = t('apiError', {
            status: response.status,
            statusText: response.statusText,
        });

        const apiError = new ApiResponseError(
            errorMessage || apiErro,
            response.status,
            errorCode,
            errorDetails,
        );
        const failure = failureWithoutReason({
            status: response.status,
            statusText: response.statusText,
            message: errorMessage,
            code: errorCode,
        });
        if (!failure) throw apiError;

        // An answer that could be read is in the log already.
        if (!errorDetails) console.error('API Error:', apiError);

        throw new ApiResponseError(
            t(failureTextKey(failure, changesNothing)),
            response.status,
            errorCode,
            errorDetails,
            { cause: apiError },
        );
    }

    const text = await response.text();
    if (!text) return undefined as T;
    try {
        return JSON.parse(text) as T;
    } catch {
        return text as T;
    }
}

/** Resolve the mutable preference exactly once: as a fresh-login destination. */
export async function getLoginDefaultWorkspaceHref(): Promise<string> {
    const scope = await serverFetch<ActiveScopeResponse>('/users/me/scope', { method: 'GET' });
    if (scope.organizationSlug === null) return ROUTES.DASHBOARD;
    if (!isOrganizationSlug(scope.organizationSlug)) {
        throw new Error('Invalid workspace scope');
    }
    return `/org/${scope.organizationSlug}/dashboard`;
}

// Type-safe server-side mutations (for use in server actions)
export async function serverMutation<T>({
    endpoint,
    data,
    method = 'POST',
    wrapInData = false,
    headers,
    publicRouteScope,
    organizationSlug,
    authToken,
    changesNothing,
}: {
    endpoint: string;
    data: any;
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    wrapInData: boolean;
    headers?: Record<string, string>;
    publicRouteScope?: 'personal';
    /** See {@link ServerFetchOptions.organizationSlug}. */
    organizationSlug?: string;
    /** See {@link ServerFetchOptions.authToken}. */
    authToken?: string;
    /** See {@link ServerFetchOptions.changesNothing}. */
    changesNothing?: boolean;
}): Promise<T> {
    return serverFetch<T>(endpoint, {
        method,
        headers,
        body: JSON.stringify(wrapInData ? { data } : data),
        publicRouteScope,
        // Spread only when set, so every other caller's options object is exactly what it was.
        ...(organizationSlug !== undefined ? { organizationSlug } : {}),
        ...(authToken ? { authToken } : {}),
        ...(changesNothing ? { changesNothing } : {}),
    });
}
