import { classifyGenerationError } from '../services/utils/error-classification.utils';

const OTHER_REASON = 'the run ended with an error';

/** The platform's own sentences and prefixes on a failed run, in plain words. */
const PLATFORM_REASONS: ReadonlyArray<readonly [start: string, reason: string]> = [
    ['Budget exceeded', 'its budget is used up'],
    ['stuck-timeout', 'the run gave no sign of life for too long'],
    ['dispatch-failed', 'the run could not be started'],
    ['enqueue-failed', 'the run could not be started'],
    ['job-runtime-not-configured', 'the run could not be started'],
    ['Tool loop hit cap', 'it used up its steps before it was done'],
];

const CLASSIFIED_REASONS: Readonly<Record<string, string>> = {
    ai_credits: 'the AI provider has no credits left',
    ai_provider: 'the AI provider returned an error',
    git_auth: 'the Git sign-in is no longer valid',
};

/** These carry another error behind them, so they are asked last. */
const STEP_REASONS: ReadonlyArray<readonly [start: string, reason: string]> = [
    ['Workspace provisioning failed', 'its copy of the repository could not be prepared'],
    ['Quality gate execution failed', 'its checks could not be run'],
    ['Workspace finalize failed', 'its changes could not be saved'],
];

function reasonOf(
    message: string,
    reasons: ReadonlyArray<readonly [start: string, reason: string]>,
): string | undefined {
    const found = reasons.find(([start]) => message.startsWith(start));
    return found?.[1];
}

/**
 * Why a run failed, for a notification that can leave the platform through a
 * channel. Never the raw error: it can hold model text, an address or a path.
 */
export function agentTaskFailureReason(errorMessage: string | null | undefined): string {
    const message = errorMessage ?? '';
    const platformReason = reasonOf(message, PLATFORM_REASONS);
    if (platformReason) {
        return platformReason;
    }
    const classified = CLASSIFIED_REASONS[classifyGenerationError(message).type];
    return classified ?? reasonOf(message, STEP_REASONS) ?? OTHER_REASON;
}
