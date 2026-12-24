import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { renderInEnglish as render } from '@/lib/__tests__/english-texts';
import userEvent from '@testing-library/user-event';
import { ONBOARDING_DEFAULT_STATE } from '@ever-works/contracts/api';
import type { OnboardingCatalogResponse, OnboardingStateResponse } from '@ever-works/contracts/api';
import { trackOnboardingEvent } from '@/app/actions/onboarding/track';
import { completeOnboarding } from '@/app/actions/onboarding/state';

vi.mock('@/i18n/navigation', () => ({
    Link: ({
        href,
        children,
        ...rest
    }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('./use-turnstile', () => ({
    useTurnstile: () => ({
        getToken: async () => '',
        ready: true,
        box: { hostRef: { current: null }, asking: false },
    }),
}));
vi.mock('@/app/actions/onboarding/track', () => ({
    trackOnboardingEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/app/actions/onboarding/state', () => ({
    completeOnboarding: vi.fn().mockResolvedValue({ success: true }),
    patchOnboardingState: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock('@/app/actions/dashboard/onboarding', () => ({
    getOnboardingPluginStatuses: vi
        .fn()
        .mockResolvedValue({ success: true, data: { connections: {}, deviceAuthStatuses: {} } }),
}));
vi.mock('@/app/actions/works/quick-create', () => ({ quickCreateWorkAction: vi.fn() }));
vi.mock('@/app/actions/telemetry/funnel', () => ({
    emitFunnelEventAction: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/app/actions/onboarding/generation-status', () => ({
    getWorkGenerationStatusAction: vi.fn(),
}));
// The step stands in for its panel's "See plans" link: what is under test is
// what the wizard does when the step leaves for another page.
vi.mock('./steps/RosterStep', () => ({
    RosterStep: ({ onLeave }: { onLeave?: () => void }) => (
        <button type="button" onClick={() => onLeave?.()}>
            See plans
        </button>
    ),
}));
vi.mock('./steps/ProfileStep', () => ({ ProfileStep: () => <div>profile</div> }));
vi.mock('./steps/PluginsCatalogStep', () => ({ PluginsCatalogStep: () => <div>plugins</div> }));
vi.mock('./steps/ConfigStep', () => ({ ConfigStep: () => <div>config</div> }));
vi.mock('./steps/CommunicationStep', () => ({
    CommunicationStep: () => <div>communication</div>,
    SLACK_CONNECTOR_PLUGIN_ID: 'slack-connector',
}));

import { EverWorksOnboardingWizard } from './EverWorksOnboardingWizard';

const CATALOG: OnboardingCatalogResponse = {
    ai: [
        {
            choice: 'ever-works',
            title: 'Ever Works AI',
            description: '',
            default: true,
            available: true,
            badges: [],
        },
    ],
    storage: [],
    db: [],
    deploy: [],
    desktop: [],
    plugins: [],
};

const STATE: OnboardingStateResponse = {
    completedAt: null,
    dismissedAt: null,
    state: ONBOARDING_DEFAULT_STATE,
};

beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, '', '/onboarding');
    vi.mocked(trackOnboardingEvent).mockClear();
    vi.mocked(completeOnboarding).mockClear();
});

afterEach(() => {
    cleanup();
});

describe('EverWorksOnboardingWizard: leaving from the agents step', () => {
    it('closes the wizard as set aside, not finished, so the billing page behind it shows', async () => {
        const user = userEvent.setup();
        const onClose = vi.fn();
        render(
            <EverWorksOnboardingWizard
                open
                initialState={STATE}
                catalog={CATALOG}
                plugins={[]}
                initialConnections={{}}
                initialDeviceAuthStatuses={{}}
                onClose={onClose}
            />,
        );

        await user.click(await screen.findByRole('button', { name: /Your agents/ }));
        await user.click(await screen.findByRole('button', { name: 'See plans' }));

        expect(onClose).toHaveBeenCalledTimes(1);
        expect(completeOnboarding).not.toHaveBeenCalled();
        expect(trackOnboardingEvent).toHaveBeenCalledWith(
            'onboarding_closed',
            expect.objectContaining({ completed: false }),
        );
    });
});
