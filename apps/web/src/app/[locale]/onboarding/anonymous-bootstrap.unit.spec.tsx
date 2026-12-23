import { screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { englishTexts, renderInEnglish } from '@/lib/__tests__/english-texts';

const mocks = vi.hoisted(() => ({ startAnonymousOnboarding: vi.fn(), refresh: vi.fn() }));

vi.mock('@/app/actions/onboarding/anonymous', () => ({
    startAnonymousOnboarding: mocks.startAnonymousOnboarding,
}));
vi.mock('@/components/onboarding/use-turnstile', () => ({
    useTurnstile: () => ({ getToken: async () => '', ready: true }),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: mocks.refresh }),
}));

import { AnonymousOnboardingBootstrap } from './anonymous-bootstrap';

const texts = englishTexts('onboarding.setup.guest');

beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
});

it('stays on the page with a way on when the server cannot be reached', async () => {
    mocks.startAnonymousOnboarding.mockRejectedValue(new TypeError('Failed to fetch'));

    renderInEnglish(<AnonymousOnboardingBootstrap />);

    expect(await screen.findByText(texts('errors.error'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: texts('retry') })).toBeInTheDocument();
});

it('names the reason the server gives', async () => {
    mocks.startAnonymousOnboarding.mockResolvedValue({ success: false, reason: 'throttled' });

    renderInEnglish(<AnonymousOnboardingBootstrap />);

    expect(await screen.findByText(texts('errors.throttled'))).toBeInTheDocument();
});
