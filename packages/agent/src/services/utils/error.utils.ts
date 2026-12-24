import { BadRequestException, HttpException, Logger } from '@nestjs/common';
import { redactErrorText } from '../../utils/error-text-redaction';

// Security: upstream API / git error strings flow back to users (on app.ever.works, possibly an
// anonymous visitor) via `normalizeGeneratorError`. They can carry credentials embedded in URLs
// (`https://user:token@host/…`), raw secret tokens lifted from a cause chain, or a key a provider
// echoes back masked (`sk-proj-****wxyz`). `redactErrorText` removes all of them, linearly on
// hostile input, BEFORE the string is returned so no caller can leak them.
function redactCredentials(message: string): string {
    return redactErrorText(message);
}

function getErrorMessage(error: unknown): string {
    if (typeof error === 'object' && error !== null) {
        return (error as any).message || (error as any).error || String(error);
    }

    return String(error);
}

function collectErrorMessages(error: unknown): string[] {
    const messages: string[] = [];
    const seen = new Set<object>();
    let current: unknown = error;

    while (current) {
        const message = getErrorMessage(current);
        if (message) {
            messages.push(message);
        }

        if (typeof current !== 'object' || current === null) {
            break;
        }

        if (seen.has(current)) {
            break;
        }

        seen.add(current);
        current = (current as any).cause;
    }

    return [...new Set(messages)];
}

export function rethrowAsNormalized(
    error: unknown,
    logger: Logger,
    context: string,
    extraFields?: Record<string, unknown>,
): never {
    if (error instanceof HttpException) {
        throw error;
    }

    logger.error(`Error ${context}:`, error);

    throw new BadRequestException({
        status: 'error',
        message: normalizeGeneratorError(error),
        ...extraFields,
    });
}

export function normalizeGeneratorError(error: any): string {
    if (!error) {
        return 'Unknown error';
    }

    const messages = collectErrorMessages(error);
    const message = messages[0] || String(error);
    const detailedMessage = messages.join(': ');

    const lowerMessage = detailedMessage.toLowerCase();

    if (lowerMessage.includes('not found')) {
        return 'Repository not found. Please verify the repository exists and try again.';
    }

    if (lowerMessage.includes('enotfound') || lowerMessage.includes('getaddrinfo')) {
        return 'Connection failed. Please check your network and try again.';
    }

    if (lowerMessage.includes('timeout') || lowerMessage.includes('timedout')) {
        return 'Request timed out. Please try again.';
    }

    if (
        lowerMessage.includes('could not read username') ||
        lowerMessage.includes('could not read password') ||
        lowerMessage.includes('no connected account found')
    ) {
        return 'Please reconnect your Git account to continue.';
    }

    // Security: only the raw upstream string falls through here (the canned
    // classification messages above carry no untrusted content). Redact
    // credentials-in-URLs and secret tokens before returning. Which message
    // wins is unchanged — only the chosen string is sanitised.
    return redactCredentials(detailedMessage || message);
}

/** What a run's status keeps of an error besides its sentence. */
export interface RunErrorDetails {
    errorCode?: string;
    errorRepository?: string;
}

const RUN_ERROR_CODE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const REPOSITORY_FULL_NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

/**
 * The code and the repository an API error answers with (`{ code, repository }` in its response),
 * for a run's status. Anything else, or a value of another shape, gives nothing.
 */
export function runErrorDetails(error: unknown): RunErrorDetails {
    if (!(error instanceof HttpException)) {
        return {};
    }
    const response = error.getResponse();
    if (typeof response !== 'object' || response === null) {
        return {};
    }
    const { code, repository } = response as { code?: unknown; repository?: unknown };
    const details: RunErrorDetails = {};
    if (typeof code === 'string' && RUN_ERROR_CODE.test(code)) {
        details.errorCode = code;
    }
    if (typeof repository === 'string' && REPOSITORY_FULL_NAME.test(repository)) {
        details.errorRepository = repository;
    }
    return details;
}
