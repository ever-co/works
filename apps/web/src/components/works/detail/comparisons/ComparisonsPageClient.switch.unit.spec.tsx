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

import { Switch } from '@/components/ui/switch';
import { ComparisonsPageClient } from './ComparisonsPageClient';

afterEach(cleanup);

function extendedAnalysisSwitch(extendedAnalysis: boolean): HTMLElement {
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
    return screen.getByRole('switch');
}

function extendedAnalysisKnob(extendedAnalysis: boolean): Element | null {
    return extendedAnalysisSwitch(extendedAnalysis).firstElementChild;
}

function backgroundClasses(element: Element): string[] {
    const classes = element.className.split(/\s+/);
    return classes.filter((name) => /(^|:)bg-/.test(name)).sort();
}

function sharedSwitchOffTrack(): string[] {
    const { unmount } = render(<Switch checked={false} />);
    const classes = backgroundClasses(screen.getByRole('switch'));
    unmount();
    return classes;
}

describe('ComparisonsPageClient extended analysis switch in a right-to-left page', () => {
    it('slides the knob leftward when on', () => {
        expect(extendedAnalysisKnob(true)).toHaveClass('translate-x-4', 'rtl:-translate-x-4');
    });

    it('keeps the knob at the start when off', () => {
        expect(extendedAnalysisKnob(false)).toHaveClass('translate-x-0');
    });
});

describe('ComparisonsPageClient extended analysis switch track', () => {
    it('paints the off track like the shared switch', () => {
        const expected = sharedSwitchOffTrack();
        expect(backgroundClasses(extendedAnalysisSwitch(false))).toEqual(expected);
    });
});
