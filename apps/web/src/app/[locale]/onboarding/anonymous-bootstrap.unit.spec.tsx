import { StrictMode } from 'react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { englishTexts, renderInEnglish } from '@/lib/__tests__/english-texts';

const mocks = vi.hoisted(() => ({ startAnonymousOnboarding: vi.fn(), refresh: vi.fn() }));

vi.mock('@/app/actions/onboarding/anonymous', () => ({
    startAnonymousOnboarding: mocks.startAnonymousOnboarding,
}));
vi.mock('@/components/onboarding/use-turnstile', () => ({
    useTurnstile: () => ({
        getToken: async () => '',
        box: { hostRef: { current: null }, asking: false },
    }),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: mocks.refresh }),
}));

import { clearGuestStartMark } from '@/lib/anonymous/guest-start-mark';
import { AnonymousOnboardingBootstrap } from './anonymous-bootstrap';

const texts = englishTexts('onboarding.setup.guest');

beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    clearGuestStartMark();
    window.location.hash = '';
});

it('stays on the page with a way on when the server cannot be reached', async () => {
    mocks.startAnonymousOnboarding.mockRejectedValue(new TypeError('Failed to fetch'));

    renderInEnglish(<AnonymousOnboardingBootstrap />);

    expect(await screen.findByText(texts('errors.unreachable'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: texts('retry') })).toBeInTheDocument();
});

it('names the reason the server gives', async () => {
    mocks.startAnonymousOnboarding.mockResolvedValue({ success: false, reason: 'throttled' });

    renderInEnglish(<AnonymousOnboardingBootstrap />);

    expect(await screen.findByText(texts('errors.throttled'))).toBeInTheDocument();
});

describe('a second start in the same tab', () => {
    const started = { success: true, userId: 'guest-1' };
    const start = mocks.startAnonymousOnboarding;

    /** The page as the visitor meets it on every arrival: a new document, the same tab. */
    function arrive(hash: string) {
        cleanup();
        window.location.hash = hash;
        renderInEnglish(<AnonymousOnboardingBootstrap />);
    }

    it('really tries again after a failure, with the same prompt and with another one', async () => {
        start.mockResolvedValue({ success: false, reason: 'throttled' });

        arrive('#prompt=a+site&corrId=one');
        await screen.findByText(texts('errors.throttled'));
        arrive('#prompt=a+site&corrId=one');
        await screen.findByText(texts('errors.throttled'));
        arrive('#prompt=another+site&corrId=two');
        await screen.findByText(texts('errors.throttled'));

        expect(start).toHaveBeenCalledTimes(3);
    });

    it('starts for a new prompt even if the start before it never got its session', async () => {
        start.mockResolvedValue(started);

        arrive('#prompt=a+site&corrId=one');
        await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
        arrive('#prompt=another+site&corrId=two');

        await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    });

    it('does not start again by itself when a start came back without a session', async () => {
        start.mockResolvedValue(started);

        arrive('#prompt=a+site&corrId=one');
        await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
        arrive('#prompt=a+site&corrId=one');

        await screen.findByText(texts('errors.attempted'));
        expect(start).toHaveBeenCalledTimes(1);

        await userEvent.click(screen.getByRole('button', { name: texts('retry') }));
        await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    });

    it('shows that it is trying again, and starts one guest however often it is pressed', async () => {
        start.mockResolvedValueOnce({ success: false, reason: 'throttled' });
        start.mockReturnValue(new Promise(() => {}));
        arrive('#prompt=a+site&corrId=one');
        const retry = await screen.findByRole('button', { name: texts('retry') });

        act(() => {
            retry.click();
            retry.click();
        });

        expect(screen.getByText(texts('starting'))).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: texts('retry') })).toBeNull();
        await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    });

    it('starts once when React mounts the page twice in development', async () => {
        start.mockResolvedValue(started);

        renderInEnglish(
            <StrictMode>
                <AnonymousOnboardingBootstrap />
            </StrictMode>,
        );

        await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
        expect(start).toHaveBeenCalledTimes(1);
    });
});
