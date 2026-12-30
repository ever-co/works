// Only one comparison runs per Work. A person who asks for another one meanwhile reads that a
// comparison is running, and never that everything is done.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { lostConnection, noAnswerToChange } from '@/lib/__tests__/lost-connection';

const generateNextComparison = vi.hoisted(() => vi.fn());
const listComparisons = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock('@/app/actions/dashboard/comparisons', () => ({
    generateNextComparison,
    generateManualComparison: vi.fn(),
    deleteComparison: vi.fn(),
    getRemainingComparisonCount: vi.fn().mockResolvedValue({ count: 3 }),
    saveComparisonAiConfig: vi.fn(),
    getAiProviderModels: vi.fn().mockResolvedValue([]),
    listComparisons,
    loadComparisonItems: vi.fn().mockResolvedValue([
        { slug: 'watering-can', name: 'Watering Can', category: 'tools' },
        { slug: 'garden-hose', name: 'Garden Hose', category: 'tools' },
    ]),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('./ComparisonGenerationProgress', () => ({ ComparisonGenerationProgress: () => null }));
vi.mock('sonner', () => ({ toast }));

import { ComparisonsPageClient } from './ComparisonsPageClient';

const ALREADY_RUNNING = {
    status: 'skipped',
    message: 'Comparison generation is already in progress for this work',
    reason: 'already_running',
};
const NOTHING_LEFT = { status: 'skipped', message: 'No more pairs available for comparison' };

beforeEach(() => {
    vi.clearAllMocks();
    listComparisons.mockResolvedValue([]);
});
afterEach(cleanup);

function renderPage(locale: 'en' | 'de') {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <ComparisonsPageClient
                workId="work-1"
                websiteUrl={null}
                initialComparisons={[]}
                availableProviders={[]}
                initialAiConfig={{ provider: null, model: null }}
            />
        </NextIntlClientProvider>,
    );
}

async function pressWhenReady(name: string) {
    const button = screen.getByRole('button', { name });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
}

async function generateAll() {
    await pressWhenReady('Generate All');
    const dialog = await screen.findByRole('dialog');
    const buttons = screen.getAllByRole('button', { name: 'Generate All' });
    const confirm = buttons.find((button) => dialog.contains(button));
    if (!confirm) {
        throw new Error('The dialog has no Generate All button');
    }
    await userEvent.click(confirm);
}

describe('ComparisonsPageClient while another comparison is running', () => {
    it('says so in the language of the page', async () => {
        generateNextComparison.mockResolvedValue(ALREADY_RUNNING);
        renderPage('de');

        await pressWhenReady('Nächsten generieren');

        await waitFor(() =>
            expect(toast.info).toHaveBeenCalledWith(
                expect.stringContaining('Für dieses Work läuft bereits ein Vergleich.'),
            ),
        );
    });

    it('does not report "Done" when Generate All could not start', async () => {
        generateNextComparison.mockResolvedValue(ALREADY_RUNNING);
        renderPage('en');

        await generateAll();

        await waitFor(() =>
            expect(toast.info).toHaveBeenCalledWith(
                expect.stringContaining('A comparison is already running for this Work.'),
            ),
        );
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('still reports "Done" when no pair is left', async () => {
        generateNextComparison.mockResolvedValue(NOTHING_LEFT);
        renderPage('en');

        await generateAll();

        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith('Done! Generated 0 comparisons.'),
        );
    });
});

describe('ComparisonsPageClient when the connection is lost', () => {
    const MAY_HAVE_STARTED = expect.objectContaining({
        description: 'It may have started all the same.',
    });

    it('says so for one comparison, and the button works again', async () => {
        generateNextComparison.mockRejectedValue(lostConnection());
        renderPage('en');

        await pressWhenReady('Generate Next');

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(noAnswerToChange, MAY_HAVE_STARTED),
        );
        expect(screen.getByRole('button', { name: 'Generate Next' })).toBeEnabled();
    });

    it('stops Generate All after one try and never says "Done"', async () => {
        generateNextComparison.mockRejectedValue(lostConnection());
        renderPage('en');

        await generateAll();

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(noAnswerToChange, MAY_HAVE_STARTED),
        );
        expect(generateNextComparison).toHaveBeenCalledTimes(1);
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('shows the comparisons that were ready before the connection was lost', async () => {
        generateNextComparison.mockRejectedValue(lostConnection());
        renderPage('en');

        await generateAll();

        await waitFor(() => expect(listComparisons).toHaveBeenCalledWith('work-1'));
    });
});
