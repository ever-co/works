import {
    BadRequestException,
    HttpException,
    InternalServerErrorException,
    Logger,
} from '@nestjs/common';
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

/** What the AI providers say, in lower case, when an account or its free models are used up. */
const AI_REFUSALS: readonly { said: readonly string[]; message: string }[] = [
    {
        said: ['free-models-per-'],
        message:
            'The free AI models have reached their limit for now. Try again later, or add your own AI key in the plugin settings.',
    },
    {
        said: [
            'insufficient credits',
            'insufficient_quota',
            'exceeded your current quota',
            'requires more credits',
            'credit balance is too low',
        ],
        message:
            'The account at the AI provider has run out of credits. Add credits there or choose another AI provider in the plugin settings. If you use the built-in one, try again later.',
    },
    {
        said: ['no endpoints found for', 'is not a valid model id', 'model_not_found'],
        message: 'This AI model is no longer offered. Choose another model and try again.',
    },
];

/** A self-hosted provider names the model it does not have: `model "llama3" not found`. */
const UNKNOWN_LOCAL_MODEL = /\bmodel ['"`][^'"`\n]{1,200}['"`] not found/;

function aiRefusalMessage(lowerMessage: string): string | undefined {
    const refusal = AI_REFUSALS.find(({ said }) =>
        said.some((text) => lowerMessage.includes(text)),
    );
    if (refusal) return refusal.message;
    if (UNKNOWN_LOCAL_MODEL.test(lowerMessage)) {
        return 'The AI provider does not have this model. Choose another model and try again.';
    }
    return undefined;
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

/** {@link rethrowAsNormalized} for a request that was right: the failure is ours, so it is a 500. */
export function rethrowAsServerFailure(error: unknown, logger: Logger, context: string): never {
    if (error instanceof HttpException) {
        throw error;
    }

    logger.error(`Error ${context}:`, error);

    throw new InternalServerErrorException({
        status: 'error',
        message: normalizeGeneratorError(error),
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

    // Before "not found", which would blame a missing model on the repository.
    const aiRefusal = aiRefusalMessage(lowerMessage);
    if (aiRefusal) {
        // The provider's own words name the model, or the page to add credits on.
        const answer = redactCredentials(detailedMessage);
        const isExplained = answer.includes(aiRefusal);
        if (isExplained) return answer;
        return `${aiRefusal} The AI provider said: ${answer}`;
    }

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
