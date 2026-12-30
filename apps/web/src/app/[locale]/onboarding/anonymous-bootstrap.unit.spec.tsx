import { StrictMode } from 'react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { englishTexts, renderInEnglish } from '@/lib/__tests__/english-texts';

const mocks = vi.hoisted(() => ({
    startAnonymousOnboarding: vi.fn(),
    refresh: vi.fn(),
    solve: vi.fn(),
    returnToOnboardingAfterSignUp: vi.fn(),
}));

vi.mock('@/app/actions/onboarding/anonymous', () => ({
    startAnonymousOnboarding: mocks.startAnonymousOnboarding,
}));
vi.mock('@/app/actions/onboarding/sign-up', () => ({
    returnToOnboardingAfterSignUp: mocks.returnToOnboardingAfterSignUp,
}));
vi.mock('@/components/onboarding/use-turnstile', () => ({
    useTurnstile: () => ({
        solve: mocks.solve,
        box: { hostRef: { current: null }, asking: false },
    }),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, onClick, children }: React.ComponentProps<'a'>) => (
        <a href={href} onClick={onClick}>
            {children}
        </a>
    ),
    useRouter: () => ({ refresh: mocks.refresh }),
}));

import { readFirstRun } from '@/components/onboarding/first-run-memory';
import { clearGuestStartMark } from '@/lib/anonymous/guest-start-mark';
import { AnonymousOnboardingBootstrap } from './anonymous-bootstrap';

const texts = englishTexts('onboarding.setup.guest');

beforeEach(() => {
    vi.clearAllMocks();
    mocks.solve.mockResolvedValue({ token: '' });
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

it('loads the new version when the page is older than the server, once', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { hash: '#prompt=Bakeries&corrId=abcdef1234', reload });
    mocks.startAnonymousOnboarding.mockRejectedValue(new UnrecognizedActionError('not found'));

    renderInEnglish(<AnonymousOnboardingBootstrap />);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: texts('retry') })).toBeNull();

    // The reload reached a server of the old version again.
    cleanup();
    renderInEnglish(<AnonymousOnboardingBootstrap />);
    expect(await screen.findByRole('button', { name: texts('retry') })).toBeInTheDocument();
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
});

it('names the reason the server gives', async () => {
    mocks.startAnonymousOnboarding.mockResolvedValue({ success: false, reason: 'throttled' });

    renderInEnglish(<AnonymousOnboardingBootstrap />);

    expect(await screen.findByText(texts('errors.throttled'))).toBeInTheDocument();
});

it('keeps the prompt for the account when the refused visitor signs up instead', async () => {
    window.history.replaceState({}, '', '/onboarding#prompt=Bakeries&corrId=abcdef1234&type=blog');
    mocks.startAnonymousOnboarding.mockResolvedValue({ success: false, reason: 'throttled' });
    mocks.returnToOnboardingAfterSignUp.mockRejectedValue(new TypeError('Failed to fetch'));

    renderInEnglish(<AnonymousOnboardingBootstrap />);
    await userEvent.click(await screen.findByRole('link', { name: texts('signUp') }));

    expect(mocks.returnToOnboardingAfterSignUp).toHaveBeenCalledTimes(1);
    expect(readFirstRun('new-account')).toMatchObject({
        prompt: 'Bakeries',
        kind: 'blog',
        correlationId: 'abcdef1234',
    });
});

it('says in how many minutes the next start is allowed', async () => {
    const refused = { success: false, reason: 'throttled', minutes: 12 };
    mocks.startAnonymousOnboarding.mockResolvedValue(refused);

    renderInEnglish(<AnonymousOnboardingBootstrap />);

    expect(await screen.findByText(/try again in 12 minutes/)).toBeInTheDocument();
});

describe('a browser that cannot run the captcha', () => {
    it.each(['blocked', 'unsupported'] as const)('is told so: %s', async (failure) => {
        mocks.solve.mockResolvedValue({ token: '', failure });
        const refused = { success: false, reason: 'captcha' };
        mocks.startAnonymousOnboarding.mockResolvedValue(refused);

        renderInEnglish(<AnonymousOnboardingBootstrap />);

        expect(await screen.findByText(texts(`errors.${failure}`))).toBeInTheDocument();
    });

    it('still gets its guest where the server wants no captcha', async () => {
        mocks.solve.mockResolvedValue({ token: '', failure: 'blocked' });
        mocks.startAnonymousOnboarding.mockResolvedValue({ success: true, userId: 'guest-1' });

        renderInEnglish(<AnonymousOnboardingBootstrap />);

        await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    });

    it('sends nothing once the page is left', async () => {
        mocks.solve.mockResolvedValue({ token: '', failure: 'cancelled' });

        renderInEnglish(<AnonymousOnboardingBootstrap />);
        await act(async () => {});

        expect(mocks.solve).toHaveBeenCalledTimes(1);
        expect(mocks.startAnonymousOnboarding).not.toHaveBeenCalled();
    });
});

describe('a browser that does not keep the session', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('is asked for cookies before a guest is made', async () => {
        vi.spyOn(navigator, 'cookieEnabled', 'get').mockReturnValue(false);

        renderInEnglish(<AnonymousOnboardingBootstrap />);

        expect(await screen.findByText(texts('errors.cookies'))).toBeInTheDocument();
        expect(mocks.startAnonymousOnboarding).not.toHaveBeenCalled();
    });

    it('is told so instead of waiting for ever', async () => {
        vi.useFakeTimers();
        mocks.startAnonymousOnboarding.mockResolvedValue({ success: true, userId: 'guest-1' });

        renderInEnglish(<AnonymousOnboardingBootstrap />);
        await act(() => vi.advanceTimersByTimeAsync(19_000));
        expect(screen.getByText(texts('starting'))).toBeInTheDocument();
        await act(() => vi.advanceTimersByTimeAsync(2_000));

        expect(screen.getByText(texts('errors.session'))).toBeInTheDocument();
        expect(screen.getByRole('button', { name: texts('retry') })).toBeInTheDocument();
    });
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

        await screen.findByText(texts('errors.session'));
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
