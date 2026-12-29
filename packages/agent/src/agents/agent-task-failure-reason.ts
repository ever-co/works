import type { NotificationPhrase } from '../notifications/notification-texts';
import { classifyGenerationError } from '../services/utils/error-classification.utils';

type Reasons = ReadonlyArray<readonly [start: string, reason: NotificationPhrase]>;

const OTHER_REASON: NotificationPhrase = 'runFailed';

/** The platform's own sentences and prefixes on a failed run, in plain words. */
const PLATFORM_REASONS: Reasons = [
    ['Budget exceeded', 'budgetUsedUp'],
    ['stuck-timeout', 'noSignOfLife'],
    ['dispatch-failed', 'notStarted'],
    ['enqueue-failed', 'notStarted'],
    ['job-runtime-not-configured', 'notStarted'],
    ['Tool loop hit cap', 'stepsUsedUp'],
];

const CLASSIFIED_REASONS: Readonly<Record<string, NotificationPhrase>> = {
    ai_credits: 'noAiCredits',
    ai_busy: 'aiProviderBusy',
    ai_provider: 'aiProviderFailed',
    git_auth: 'gitSignInExpired',
};

/** These carry another error behind them, so they are asked last. */
const STEP_REASONS: Reasons = [
    ['Workspace provisioning failed', 'noRepositoryCopy'],
    ['Quality gate execution failed', 'checksNotRun'],
    ['Workspace finalize failed', 'changesNotSaved'],
];

function reasonOf(message: string, reasons: Reasons): NotificationPhrase | undefined {
    const found = reasons.find(([start]) => message.startsWith(start));
    return found?.[1];
}

/**
 * Why a run failed, for a notification that can leave the platform through a
 * channel. Never the raw error: it can hold model text, an address or a path.
 */
export function agentTaskFailureReason(
    errorMessage: string | null | undefined,
): NotificationPhrase {
    const message = errorMessage ?? '';
    const platformReason = reasonOf(message, PLATFORM_REASONS);
    if (platformReason) {
        return platformReason;
    }
    const classified = CLASSIFIED_REASONS[classifyGenerationError(message).type];
    return classified ?? reasonOf(message, STEP_REASONS) ?? OTHER_REASON;
}
