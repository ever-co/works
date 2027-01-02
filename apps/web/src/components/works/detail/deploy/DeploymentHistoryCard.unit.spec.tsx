import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages, localeNames, rawText } from '@/lib/__tests__/locale-messages';
import type { WebsiteDeploymentView } from '@/lib/works/website-deployments';

const { router, followPage, serverAnswers, goBack } = vi.hoisted(() => ({
    goBack: vi.fn(),
    router: { refresh: vi.fn(), replace: vi.fn() },
    followPage: vi.fn(() => () => undefined),
    serverAnswers: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({ useRouter: () => router, Link: () => null }));
vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction: serverAnswers }));
vi.mock('@/app/actions/dashboard/deploy', () => ({ goBackToDeployment: goBack }));
vi.mock('@/lib/utils', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/utils')>()),
    pageIntervalRefresh: followPage,
}));

import { DeploymentHistoryCard } from './DeploymentHistoryCard';

function deployment(view: Partial<WebsiteDeploymentView> = {}): WebsiteDeploymentView {
    return {
        id: 'd1',
        createdAt: '2026-12-28T01:00:00.000Z',
        result: 'online',
        providerName: 'Vercel',
        place: null,
        startedBy: 'person',
        personName: 'ines',
        note: null,
        report: null,
        address: null,
        earlierVersion: null,
        ...view,
    };
}

function renderCard(
    deployments: readonly WebsiteDeploymentView[] | null,
    { locale = 'en', isDeploying = false, canDeploy = true } = {},
) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <DeploymentHistoryCard
                workId="work-1"
                deployments={deployments}
                isDeploying={isDeploying}
                canDeploy={canDeploy}
            />
        </NextIntlClientProvider>,
    );
}

describe('DeploymentHistoryCard', () => {
    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    it('says when, with what result, where and by whom, and why it failed', () => {
        renderCard([
            deployment({
                id: 'd2',
                result: 'failed',
                note: 'reported',
                report: 'The quota is used up',
                place: 'ownAccount',
                startedBy: 'contentChange',
                personName: null,
            }),
            deployment({ address: 'https://gardens.example.com/' }),
        ]);

        const [failed, online] = screen.getAllByTestId('deployment-history-row');
        expect(failed).toHaveTextContent('Failed');
        expect(failed).toHaveTextContent('Vercel, own account · Started after a content change');
        expect(failed).toHaveTextContent('The quota is used up');
        expect(within(failed).queryByRole('link')).toBeNull();

        expect(online).toHaveTextContent('Went online');
        expect(online).toHaveTextContent('Vercel · Started by ines');
        expect(within(online).getByRole('link', { name: 'gardens.example.com' })).toHaveAttribute(
            'href',
            'https://gardens.example.com/',
        );
    });

    it('shows ten deployments and the others on request', () => {
        renderCard(Array.from({ length: 12 }, (_, index) => deployment({ id: `d${index}` })));
        expect(screen.getAllByTestId('deployment-history-row')).toHaveLength(10);

        fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

        expect(screen.getAllByTestId('deployment-history-row')).toHaveLength(12);
        expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    });

    it('tells a website without deployments from deployments that could not be read', async () => {
        serverAnswers.mockResolvedValue(true);
        renderCard([]);
        expect(screen.getByText(/No deployments are recorded/)).toBeInTheDocument();
        cleanup();

        renderCard(null);
        expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    });

    it('stays when "Try again" gets no answer: a reload would replace the page', async () => {
        serverAnswers.mockResolvedValue(false);
        renderCard(null);
        const tryAgain = screen.getByRole('button', { name: 'Try again' });

        fireEvent.click(tryAgain);

        await waitFor(() => expect(serverAnswers).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(tryAgain).toBeEnabled());
        expect(router.refresh).not.toHaveBeenCalled();
    });

    it('follows a running deployment to its end when the page does not', () => {
        const running = [deployment({ result: 'inProgress' })];

        renderCard(running, { isDeploying: true });
        renderCard([deployment()]);
        expect(followPage).not.toHaveBeenCalled();

        renderCard(running);
        expect(followPage).toHaveBeenCalledTimes(1);
    });

    describe('going back to a version', () => {
        const earlier = deployment({
            id: 'd1',
            createdAt: '2026-12-27T09:30:00.000Z',
            earlierVersion: 'abc1234',
        });
        const live = deployment({ id: 'd2' });

        it('asks first, naming the day and the version, and then starts it', async () => {
            goBack.mockResolvedValue({ success: true });
            renderCard([live, earlier]);

            fireEvent.click(screen.getByRole('button', { name: 'Go back to this version' }));
            const dialog = screen.getByRole('dialog');
            expect(dialog).toHaveTextContent('2026');
            expect(dialog).toHaveTextContent('Version abc1234');
            expect(goBack).not.toHaveBeenCalled();

            fireEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
            await waitFor(() => expect(goBack).toHaveBeenCalledWith('work-1', 'd1'));
            await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        });

        it('keeps the question open and says why it did not start', async () => {
            goBack.mockResolvedValue({ success: false, error: 'A deployment is still running.' });
            renderCard([live, earlier]);

            fireEvent.click(screen.getByRole('button', { name: 'Go back to this version' }));
            fireEvent.click(screen.getByRole('button', { name: 'Go back' }));

            expect(await screen.findByRole('alert')).toHaveTextContent('still running');
        });

        it('is not offered while a deployment runs or when the website cannot be deployed', () => {
            renderCard([deployment({ id: 'd3', result: 'inProgress' }), live, earlier]);
            renderCard([live, earlier], { isDeploying: true });
            renderCard([live, earlier], { canDeploy: false });

            expect(screen.queryByRole('button', { name: 'Go back to this version' })).toBeNull();
        });
    });

    it.each(localeNames().filter((locale) => locale !== 'en'))('is translated in %s', (locale) => {
        const root = 'dashboard.workDetail.deploy.history';
        const texts = [
            'title',
            'empty',
            'loadFailed',
            'results.online',
            'notes.timedOut',
            'goBack.what',
        ];
        const english = texts.filter(
            (text) => rawText(locale, `${root}.${text}`) === rawText('en', `${root}.${text}`),
        );
        expect(english).toEqual([]);
    });
});
