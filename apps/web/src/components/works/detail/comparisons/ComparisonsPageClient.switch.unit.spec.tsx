import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

function extendedAnalysisKnob(extendedAnalysis: boolean): Element | null {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <ComparisonsPageClient
                workId="work-1"
                websiteUrl={null}
                initialComparisons={[]}
                availableProviders={[{ id: 'provider-a', name: 'Provider A', configured: true }]}
                initialAiConfig={{ provider: null, model: null, extendedAnalysis }}
            />
        </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'AI Model' }));
    return screen.getByRole('switch').firstElementChild;
}

describe('ComparisonsPageClient extended analysis switch in a right-to-left page', () => {
    it('slides the knob leftward when on', () => {
        expect(extendedAnalysisKnob(true)).toHaveClass('translate-x-4', 'rtl:-translate-x-4');
    });

    it('keeps the knob at the start when off', () => {
        expect(extendedAnalysisKnob(false)).toHaveClass('translate-x-0');
    });
});
