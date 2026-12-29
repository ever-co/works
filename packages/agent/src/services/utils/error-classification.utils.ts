import type {
    GenerationOperation,
    NotificationService,
} from '@src/notifications/notification.service';
import { redactErrorText } from '../../utils/error-text-redaction';
import { isGitSignInError, isMovedRepositoryMessage } from '../../utils/git-repository.utils';
import { sanitizeDescription } from '../../utils/sanitize.util';

// Security: the raw `error.message` captured here originates from external,
// attacker-influenceable sources — AI provider HTTP error bodies (OpenRouter,
// a misconfigured self-hosted Ollama, etc.) and git remotes. It flows verbatim
// into NotificationService.notify* methods, which persist it to the in-app
// notifications table AND emit it on the multi-channel fanout (email/webhook/
// Slack). Sanitize it ONCE at this chokepoint so every downstream consumer is
// covered: (1) the same redaction as the error text on the Work (before the cap,
// which could cut a match in half), (2) cap length + strip control chars/newlines
// (drops noisy internal diagnostics and bounds payload size), and (3) neutralize
// HTML angle brackets
// so a `Invalid key<script>…</script>` body can never render as live markup if
// a notification surface ever interpolates the message without HTML-encoding.
const ERROR_MESSAGE_MAX_LENGTH = 500;

function sanitizeErrorMessage(message: string): string {
    // sanitizeDescription caps length, strips control chars, removes newlines
    // and collapses whitespace — but it does NOT touch `<`/`>`, so strip those
    // explicitly to defang stored-XSS payloads in the provider error string.
    const redacted = redactErrorText(message);
    return sanitizeDescription(redacted, ERROR_MESSAGE_MAX_LENGTH).replace(/[<>]/g, '');
}

export type ErrorClassificationType =
    'ai_credits' | 'ai_busy' | 'ai_provider' | 'git_auth' | 'account_level' | 'unknown';

export type ErrorClassification = {
    type: ErrorClassificationType;
    provider: string;
    message: string;
};

/** What a provider is called when the error names none. */
export const UNNAMED_AI_PROVIDER = 'AI Provider';
export const UNNAMED_GIT_PROVIDER = 'Git Provider';

export function classifyGenerationError(error: unknown): ErrorClassification {
    const rawMessage = error instanceof Error ? error.message : String(error);
    // Security: sanitize the externally-sourced message before it is stored in
    // `classification.message` and forwarded to user-facing notifications.
    const message = sanitizeErrorMessage(rawMessage);
    // Classification still keys off the (raw, lowercased) text so substring
    // matching is unaffected by sanitization of the returned message.
    const errorLower = rawMessage.toLowerCase();

    // First, because the sentence names a repository, and a name such as "credits-data" would
    // match one of the word lists below.
    if (isMovedRepositoryMessage(rawMessage)) {
        return { type: 'account_level', provider: '', message };
    }

    if (isGitSignInError(error)) {
        return { type: 'git_auth', provider: detectGitProvider(errorLower), message };
    }

    const aiProvider = detectAiProvider(errorLower);
    const namesOnlyGit = namesGit(errorLower) && aiProvider === UNNAMED_AI_PROVIDER;

    // The hourly limit of a Git host: no sign-in helps, and no AI provider is involved.
    if (namesOnlyGit && isBusyError(errorLower)) {
        return { type: 'unknown', provider: '', message };
    }

    // Some providers write both of the next two, and only the used-up quota lasts.
    if (isUsedUpQuotaError(errorLower)) {
        return { type: 'ai_credits', provider: aiProvider, message };
    }

    // Before the loose words: a sentence about a short limit often links to the billing page.
    if (isBusyError(errorLower)) {
        return { type: 'ai_busy', provider: aiProvider, message };
    }

    if (isAiCreditsError(errorLower)) {
        return { type: 'ai_credits', provider: aiProvider, message };
    }

    if (namesOnlyGit && isGitAuthError(errorLower)) {
        return { type: 'git_auth', provider: detectGitProvider(errorLower), message };
    }

    if (isAiProviderError(errorLower)) {
        return { type: 'ai_provider', provider: aiProvider, message };
    }

    if (isGitAuthError(errorLower)) {
        return { type: 'git_auth', provider: detectGitProvider(errorLower), message };
    }

    if (isAccountLevelError(errorLower)) {
        return { type: 'account_level', provider: '', message };
    }

    return { type: 'unknown', provider: '', message };
}

export async function notifyForClassifiedError(
    notificationService: NotificationService,
    userId: string,
    workId: string,
    workName: string,
    classification: ErrorClassification,
    operation: GenerationOperation = 'generation',
): Promise<void> {
    switch (classification.type) {
        case 'ai_credits':
            await notificationService.notifyAiCreditsDepleted(
                userId,
                classification.provider,
                classification.message,
            );
            break;

        case 'ai_busy':
            await notificationService.notifyAiProviderBusy(userId, classification.provider);
            break;

        case 'ai_provider':
            await notificationService.notifyAiProviderError(
                userId,
                classification.provider,
                classification.message,
            );
            break;

        case 'git_auth':
            await notificationService.notifyGitAuthExpired(userId, classification.provider);
            break;

        case 'account_level':
            await notificationService.notifyGenerationAccountError(
                userId,
                workId,
                workName,
                classification.message,
            );
            break;

        case 'unknown':
            await notificationService.notifyGenerationFailed({
                userId,
                workId,
                workName,
                operation,
            });
            break;
    }
}

function isUsedUpQuotaError(error: string): boolean {
    return (
        error.includes('insufficient_quota') ||
        error.includes('quota exceeded') ||
        error.includes('exceeded your current quota')
    );
}

/** The provider answers again in a few minutes, without anybody paying or changing anything. */
function isBusyError(error: string): boolean {
    return /rate[ _-]?limit|too many requests|overloaded/.test(error);
}

function isAiCreditsError(error: string): boolean {
    return error.includes('credits') || error.includes('billing');
}

function isAiProviderError(error: string): boolean {
    return (
        error.includes('invalid_api_key') ||
        error.includes('authentication') ||
        error.includes('unauthorized') ||
        error.includes('api key')
    );
}

/** "git" only as a word of its own, so that "digital" names nobody. */
function namesGit(error: string): boolean {
    return /github|gitlab|bitbucket|(^|[^a-z])git([^a-z]|$)/.test(error);
}

function isGitAuthError(error: string): boolean {
    return (
        namesGit(error) &&
        (error.includes('authentication') ||
            error.includes('unauthorized') ||
            error.includes('token') ||
            error.includes('expired') ||
            error.includes('permission denied'))
    );
}

function isAccountLevelError(error: string): boolean {
    return (
        error.includes('account') ||
        error.includes('subscription') ||
        error.includes('plan limit') ||
        error.includes('not configured')
    );
}

function detectAiProvider(error: string): string {
    if (error.includes('openai')) return 'OpenAI';
    if (error.includes('anthropic') || error.includes('claude')) return 'Anthropic';
    if (error.includes('google') || error.includes('gemini')) return 'Google';
    if (error.includes('groq')) return 'Groq';
    if (error.includes('ollama')) return 'Ollama';
    if (error.includes('lm-studio') || error.includes('lmstudio') || error.includes('lm studio'))
        return 'LM Studio';
    if (error.includes('vllm')) return 'vLLM';
    if (error.includes('openrouter')) return 'OpenRouter';
    return UNNAMED_AI_PROVIDER;
}

/** The name of a Git provider for people, from an error text or from its id. */
export function detectGitProvider(error: string): string {
    if (error.includes('github')) return 'GitHub';
    if (error.includes('gitlab')) return 'GitLab';
    if (error.includes('bitbucket')) return 'Bitbucket';
    return UNNAMED_GIT_PROVIDER;
}
