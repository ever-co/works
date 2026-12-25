import { gitProviderErrorKey } from '@/lib/api/git-provider-error';
import { isRequestLimit } from '@/lib/api/request-limit';

/** Codes for refusals the API sends without one. Their text is in the language of the page. */
export const REQUEST_LIMIT_CODE = 'REQUEST_LIMIT';
export const GIT_PROVIDER_CODE = 'GIT_PROVIDER_NOT_AVAILABLE';

/** The code of the API for a start that was sent before and is still creating its Work. */
export const START_RUNNING_CODE = 'quick_create_running';

interface Refusal {
    statusCode: number;
    code?: string;
    /** The body of the API's answer, with its own text. */
    details?: Record<string, unknown>;
}

/** What went wrong when a Work could not be started: the code of the API, else one of ours. */
export function startRefusalCode({ statusCode, code, details }: Refusal): string | undefined {
    if (code) return code;
    const apiText = typeof details?.message === 'string' ? details.message : null;
    if (isRequestLimit(statusCode, apiText)) return REQUEST_LIMIT_CODE;
    if (gitProviderErrorKey(details?.error)) return GIT_PROVIDER_CODE;
    return undefined;
}
