import type { OnboardingStateResponse } from '@ever-works/contracts/api';

interface SetupWizardFacts {
    /** How many Works the person has; `null` when they could not be counted. */
    totalWorks: number | null;
    /** Whether what the person did with the wizard before could be read. */
    isOnboardingRead: boolean;
    onboarding: Pick<OnboardingStateResponse, 'dismissedAt' | 'completedAt'>;
}

/**
 * Whether the setup wizard opens over the page on its own: only for a person known to have no
 * Work who never closed or finished it. "Not known" is never taken for "none".
 */
export function opensSetupWizard(facts: SetupWizardFacts): boolean {
    const isClosed = Boolean(facts.onboarding.dismissedAt);
    return isKnownBeginner(facts) && !isClosed;
}

/** Whether the header offers to go on with a wizard the person closed before finishing it. */
export function offersSetupWizard(facts: SetupWizardFacts): boolean {
    const isClosed = Boolean(facts.onboarding.dismissedAt);
    return isKnownBeginner(facts) && isClosed;
}

function isKnownBeginner(facts: SetupWizardFacts): boolean {
    const hasNoWorks = facts.totalWorks === 0;
    const isFinished = Boolean(facts.onboarding.completedAt);
    return hasNoWorks && facts.isOnboardingRead && !isFinished;
}
