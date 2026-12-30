import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { renderInEnglish as render } from '@/lib/__tests__/english-texts';
import userEvent from '@testing-library/user-event';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { ONBOARDING_DEFAULT_STATE } from '@ever-works/contracts/api';

const {
    quickCreateWorkAction,
    findStartedWorkAction,
    getWorkGenerationStatusAction,
    onOpenWork,
    turnstile,
} = vi.hoisted(() => ({
    quickCreateWorkAction: vi.fn(),
    findStartedWorkAction: vi.fn(),
    getWorkGenerationStatusAction: vi.fn(),
    onOpenWork: vi.fn(),
    turnstile: { ready: true },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('./use-turnstile', () => ({
    useTurnstile: () => ({
        getToken: async () => '',
        ready: turnstile.ready,
        box: { hostRef: { current: null }, asking: false },
    }),
}));
vi.mock('@/app/actions/onboarding/track', () => ({ trackOnboardingEvent: async () => undefined }));
vi.mock('@/app/actions/onboarding/state', () => ({
    completeOnboarding: vi.fn(),
    patchOnboardingState: async () => ({ success: true }),
}));
vi.mock('@/app/actions/dashboard/onboarding', () => ({ getOnboardingPluginStatuses: vi.fn() }));
vi.mock('@/app/actions/works/quick-create', () => ({ quickCreateWorkAction }));
vi.mock('@/app/actions/onboarding/started-work', () => ({ findStartedWorkAction }));
vi.mock('@/app/actions/telemetry/funnel', () => ({ emitFunnelEventAction: vi.fn() }));
vi.mock('@/app/actions/onboarding/generation-status', () => ({ getWorkGenerationStatusAction }));
// The heavy steps are not under test here; they only have to exist.
vi.mock('./steps/RosterStep', () => ({ RosterStep: () => null }));
vi.mock('./steps/ProfileStep', () => ({ ProfileStep: () => null }));
vi.mock('./steps/PluginsCatalogStep', () => ({ PluginsCatalogStep: () => null }));
vi.mock('./steps/ConfigStep', () => ({ ConfigStep: () => null }));
vi.mock('./steps/CommunicationStep', () => ({
    CommunicationStep: () => null,
    SLACK_CONNECTOR_PLUGIN_ID: 'slack-connector',
}));

import { EverWorksOnboardingWizard } from './EverWorksOnboardingWizard';
import { keepRunForNextAccount } from './first-run-memory';

const HANDOFF = '/onboarding#prompt=AI%20robots%20directory&corrId=abcdef1234&type=directory';
const WORK = { id: 'w-1', slug: 'ai-robots', name: 'AI robots directory' };
const STARTED = {
    success: true,
    data: { status: 'pending', work: WORK, generation: { historyId: 'h-1', message: '' } },
};

function openPage(accountId = 'guest-1') {
    render(
        <EverWorksOnboardingWizard
            open
            initialState={{ completedAt: null, dismissedAt: null, state: ONBOARDING_DEFAULT_STATE }}
            catalog={{ ai: [], storage: [], db: [], deploy: [], desktop: [], plugins: [] }}
            plugins={[]}
            initialConnections={{}}
            initialDeviceAuthStatuses={{}}
            accountId={accountId}
            onClose={vi.fn()}
            onOpenWork={onOpenWork}
        />,
    );
}

/** The same tab and address bar, everything on the page new. */
function reload(accountId?: string) {
    cleanup();
    openPage(accountId);
}

/** Lets every pending timer, effect and promise of the page settle. */
async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
    });
}

const prompt = () => screen.findByTestId('onboarding-prompt-input');

describe('EverWorksOnboardingWizard on /onboarding after a reload or Back', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        sessionStorage.clear();
        turnstile.ready = true;
        window.history.replaceState({}, '', HANDOFF);
        quickCreateWorkAction.mockResolvedValue(STARTED);
        getWorkGenerationStatusAction.mockResolvedValue({
            ok: true,
            status: { status: 'generating', stepName: 'Generate items' },
        });
    });

    afterEach(cleanup);

    it('goes on following the Work that is being generated, without starting another', async () => {
        openPage();
        await screen.findByTestId('onboarding-console-open-work');

        reload();

        expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
        expect(await prompt()).toHaveValue('AI robots directory');
        await settle();
        expect(getWorkGenerationStatusAction).toHaveBeenLastCalledWith('w-1');
        expect(quickCreateWorkAction).toHaveBeenCalledTimes(1);
    });

    it('brings the edited prompt back after a refused start, and waits for the button', async () => {
        quickCreateWorkAction.mockResolvedValue({ success: false, error: 'Refused' });
        openPage();
        await screen.findByTestId('onboarding-generate-error');
        await userEvent.type(await prompt(), ' in Lisbon');

        reload();

        expect(await prompt()).toHaveValue('AI robots directory in Lisbon');
        await settle();
        expect(quickCreateWorkAction).toHaveBeenCalledTimes(1);

        await userEvent.click(screen.getByTestId('onboarding-generate-now'));
        await waitFor(() => expect(quickCreateWorkAction).toHaveBeenCalledTimes(2));
        expect(quickCreateWorkAction.mock.calls[1][0]).toMatchObject({
            prompt: 'AI robots directory in Lisbon',
            kind: 'directory',
            correlationId: 'abcdef1234',
        });
    });

    it('still starts by itself when the reload came before the first start', async () => {
        turnstile.ready = false;
        openPage();
        await prompt();
        turnstile.ready = true;

        reload();

        await waitFor(() => expect(quickCreateWorkAction).toHaveBeenCalledTimes(1));
    });

    it('still brings the attached files along after a reload', async () => {
        turnstile.ready = false;
        window.history.replaceState({}, '', `${HANDOFF}&files=body.signature`);
        openPage();
        await prompt();
        turnstile.ready = true;

        reload();

        await waitFor(() => expect(quickCreateWorkAction).toHaveBeenCalledTimes(1));
        expect(quickCreateWorkAction.mock.calls[0][0].filesNote).toBe('body.signature');
    });

    it('starts the prompt by itself for somebody who signed up in between', async () => {
        keepRunForNextAccount(window.location);
        window.history.replaceState({}, '', '/onboarding');

        openPage('new-account');

        await waitFor(() => expect(quickCreateWorkAction).toHaveBeenCalledTimes(1));
        expect(quickCreateWorkAction.mock.calls[0][0]).toMatchObject({
            prompt: 'AI robots directory',
            kind: 'directory',
            correlationId: 'abcdef1234',
        });
    });

    it('does not send the person to a Work they came Back from', async () => {
        openPage();
        await userEvent.click(await screen.findByTestId('onboarding-console-open-work'));
        onOpenWork.mockClear();
        getWorkGenerationStatusAction.mockResolvedValue({
            ok: true,
            status: { status: 'generated' },
        });

        reload();

        expect(await screen.findByText('All done. Open your Work below.')).toBeInTheDocument();
        expect(screen.getByRole('log').textContent).not.toContain('Opening it now');
        await settle();
        expect(onOpenWork).not.toHaveBeenCalled();
    });

    it('starts a second prompt from the home page as a new Work', async () => {
        openPage();
        await screen.findByTestId('onboarding-console-open-work');
        window.history.replaceState({}, '', '/onboarding#prompt=Bakeries&corrId=second5678');

        reload();

        await waitFor(() => expect(quickCreateWorkAction).toHaveBeenCalledTimes(2));
        expect(quickCreateWorkAction.mock.calls[1][0]).toMatchObject({
            prompt: 'Bakeries',
            correlationId: 'second5678',
        });
    });

    it('goes on following a Work that was started after "Customize setup"', async () => {
        quickCreateWorkAction.mockResolvedValueOnce({ success: false, error: 'Refused' });
        openPage();
        await screen.findByTestId('onboarding-generate-error');
        await userEvent.click(screen.getByRole('button', { name: /customize setup/i }));
        await userEvent.click(screen.getByRole('button', { name: /create your first work/i }));
        await userEvent.click(await screen.findByTestId('onboarding-generate-now'));
        await screen.findByTestId('onboarding-console-open-work');

        reload();

        expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
        await settle();
        expect(getWorkGenerationStatusAction).toHaveBeenLastCalledWith('w-1');
        expect(quickCreateWorkAction).toHaveBeenCalledTimes(2);
    });

    describe('when the answer to the start is lost', () => {
        const gatewayPage = new Error('An unexpected response was received from the server.');

        beforeEach(() => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            quickCreateWorkAction.mockRejectedValue(gatewayPage);
        });

        afterEach(() => vi.useRealTimers());

        it('finds the Work and follows it, without a second start', async () => {
            findStartedWorkAction.mockResolvedValueOnce(null).mockResolvedValue(WORK);
            openPage();
            await settle();
            expect(screen.queryByTestId('onboarding-generate-error')).toBeNull();

            await act(() => vi.advanceTimersByTimeAsync(6_500));

            expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
            expect(findStartedWorkAction).toHaveBeenLastCalledWith('abcdef1234');
            expect(getWorkGenerationStatusAction).toHaveBeenLastCalledWith('w-1');
            expect(quickCreateWorkAction).toHaveBeenCalledTimes(1);
        });

        it('says no longer that all attached files come along, and still names the one left out', async () => {
            const notes = () =>
                screen.getAllByTestId('onboarding-prompt-note').map((note) => note.textContent);
            const FILM_LEFT =
                'These files could not be added: film.mov. Add them in the Knowledge Base of your Work.';
            findStartedWorkAction.mockResolvedValue(WORK);
            window.history.replaceState({}, '', `${HANDOFF}&files=body.signature&left=film.mov`);
            openPage();
            await settle();
            expect(notes()).toEqual([
                expect.stringContaining('go into the Knowledge Base'),
                FILM_LEFT,
            ]);

            await act(() => vi.advanceTimersByTimeAsync(3_500));

            expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
            expect(notes()).toEqual([FILM_LEFT]);
        });

        it('waits for the Work when the server is still making it for an earlier request', async () => {
            quickCreateWorkAction.mockReset().mockResolvedValue({
                success: false,
                error: 'This Work is being created right now.',
                code: 'quick_create_running',
            });
            findStartedWorkAction.mockResolvedValueOnce(null).mockResolvedValue(WORK);
            openPage();
            await settle();
            expect(screen.queryByTestId('onboarding-generate-error')).toBeNull();

            await act(() => vi.advanceTimersByTimeAsync(6_500));

            expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
            expect(quickCreateWorkAction).toHaveBeenCalledTimes(1);
        });

        it('says so in the language of the page when there is no Work', async () => {
            findStartedWorkAction.mockResolvedValue(null);
            openPage();
            await settle();

            await act(() => vi.advanceTimersByTimeAsync(12_500));

            const refusal = await screen.findByTestId('onboarding-generate-error');
            expect(refusal.textContent).not.toContain(gatewayPage.message);
            expect(quickCreateWorkAction).toHaveBeenCalledTimes(1);
        });
    });

    describe('when a release has replaced the version of the page', () => {
        const newVersion = vi.fn();
        const notFound = new UnrecognizedActionError('Server Action was not found on the server.');

        beforeEach(() => {
            const { href, hash, pathname, search, origin } = window.location;
            const reload = newVersion;
            vi.stubGlobal('location', { href, hash, pathname, search, origin, reload });
        });

        afterEach(() => vi.unstubAllGlobals());

        it('loads the new one and starts the prompt there by itself', async () => {
            quickCreateWorkAction.mockRejectedValueOnce(notFound);
            openPage();
            await waitFor(() => expect(newVersion).toHaveBeenCalledTimes(1));
            expect(screen.queryByTestId('onboarding-generate-error')).toBeNull();

            reload();

            expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
            expect(quickCreateWorkAction).toHaveBeenCalledTimes(2);
            const [first, second] = quickCreateWorkAction.mock.calls.map(([input]) => input);
            expect(second.correlationId).toBe(first.correlationId);
        });

        it('loads the new one and goes on following the Work there', async () => {
            getWorkGenerationStatusAction.mockRejectedValueOnce(notFound);
            openPage();
            await waitFor(() => expect(newVersion).toHaveBeenCalledTimes(1));

            reload();

            expect(await screen.findByTestId('onboarding-console-open-work')).toBeInTheDocument();
            expect(quickCreateWorkAction).toHaveBeenCalledTimes(1);
        });
    });

    it('offers the prompt again once the Work is gone', async () => {
        openPage();
        await screen.findByTestId('onboarding-console-open-work');
        getWorkGenerationStatusAction.mockResolvedValue({ ok: false, reason: 'not-found' });
        reload();
        await screen.findByText('Stopped following the generation');

        reload();

        expect(await screen.findByTestId('onboarding-generate-now')).toBeInTheDocument();
        expect(await prompt()).toHaveValue('AI robots directory');
    });

    it('shows nothing of it to another account in the same tab', async () => {
        openPage();
        await screen.findByTestId('onboarding-console-open-work');

        reload('person-2');

        expect(await screen.findByText(/step 1 of 11/i)).toBeInTheDocument();
        expect(screen.queryByTestId('onboarding-prompt-input')).toBeNull();
    });
});
