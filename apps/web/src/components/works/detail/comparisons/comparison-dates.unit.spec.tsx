import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import type { ComparisonData } from '@/lib/api/work';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ComparisonDetailClient } from './ComparisonDetailClient';
import { ComparisonsPageClient } from './ComparisonsPageClient';

vi.mock('@/app/actions/dashboard/comparisons', () => ({
    getAiProviderModels: () => Promise.resolve([]),
    getRemainingComparisonCount: vi.fn(),
    loadComparisonItems: () => Promise.resolve([]),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const COMPARISON = {
    id: 'comparison-1',
    slug: 'fern-vs-ivy',
    title: 'Fern vs Ivy',
    item_a_name: 'Fern',
    item_b_name: 'Ivy',
    item_a_slug: 'fern',
    item_b_slug: 'ivy',
    category: 'Plants',
    summary: 'Both like shade.',
    dimensions: [],
    generated_at: '2026-12-03T10:00:00.000Z',
} as unknown as ComparisonData;

function renderInGerman(node: ReactNode) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

it('dates a comparison in German in the list of a Work', () => {
    renderInGerman(
        <ComparisonsPageClient
            workId="work-1"
            websiteUrl={null}
            initialComparisons={[COMPARISON]}
            availableProviders={[]}
            initialAiConfig={{ provider: null, model: null }}
        />,
    );
    expect(screen.getByText('3. Dez. 2026')).toBeInTheDocument();
});

it('dates a comparison in German on its own page', () => {
    renderInGerman(<ComparisonDetailClient workId="work-1" comparison={COMPARISON} />);
    expect(screen.getByText('3. Dez. 2026')).toBeInTheDocument();
});
