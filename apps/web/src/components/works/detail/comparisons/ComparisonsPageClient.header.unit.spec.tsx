// On a phone the Comparisons header stacks its title over the actions, and the actions wrap,
// so Generate All stays on screen.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/app/actions/dashboard/comparisons', () => ({
    generateNextComparison: vi.fn(),
    generateManualComparison: vi.fn(),
    deleteComparison: vi.fn(),
    getRemainingComparisonCount: vi.fn(),
    saveComparisonAiConfig: vi.fn(),
    getAiProviderModels: vi.fn().mockResolvedValue([]),
    listComparisons: vi.fn(),
    loadComparisonItems: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { ComparisonsPageClient } from './ComparisonsPageClient';

afterEach(cleanup);

function renderPage() {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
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

function actionsRow(): HTMLElement {
    const generateAll = screen.getByRole('button', { name: 'Generate All' });
    const row = generateAll.parentElement;
    if (!row) {
        throw new Error('Generate All has no parent');
    }
    return row;
}

describe('ComparisonsPageClient without a comparison', () => {
    it('keeps the text off the border of its box', () => {
        renderPage();

        const title = screen.getByRole('heading', { name: 'No comparisons yet' });
        expect(title.parentElement).toHaveClass('border-dashed', 'px-4');
    });
});

describe('ComparisonsPageClient header on a narrow screen', () => {
    it('wraps the three actions instead of pushing Generate All off screen', () => {
        renderPage();

        const row = actionsRow();
        expect(row).toHaveClass('flex', 'flex-wrap');
        expect(row).toContainElement(screen.getByRole('button', { name: 'Compare Items' }));
        expect(row).toContainElement(screen.getByRole('button', { name: 'Generate Next' }));
    });

    it('stacks the title over the actions, title first, below the small breakpoint', () => {
        renderPage();

        const row = actionsRow();
        const heading = screen.getByRole('heading', { name: 'Comparisons' });
        const header = row.parentElement;
        expect(header).toHaveClass('flex-col', 'sm:flex-row');
        expect(header?.firstElementChild).toContainElement(heading);
        expect(header?.lastElementChild).toBe(row);
    });
});
