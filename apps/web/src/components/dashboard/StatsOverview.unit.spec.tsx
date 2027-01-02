import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

import { StatsOverview } from './StatsOverview';

describe('StatsOverview: a long amount in a narrow tile', () => {
    it('moves below the icon instead of being cut', () => {
        render(<StatsOverview monthSpendCents={4_095_372} />);

        const amount = screen.getByText(/40,953\.72/);
        expect(amount.parentElement).toHaveClass('flex-wrap');
        expect(amount).toHaveClass('wrap-anywhere');
        expect(amount).not.toHaveClass('truncate');
    });
});

describe('StatsOverview: a total that could not be read', () => {
    it('is shown as not known, and a counted 0 stays 0', () => {
        const { container } = render(
            <StatsOverview
                totalWorks={null}
                totalItems={0}
                activeWebsites={3}
                totalMissions={null}
                totalIdeas={null}
            />,
        );

        const values = [...container.querySelectorAll('.tabular-nums')].map(
            (value) => value.textContent,
        );
        expect(values.slice(0, 5)).toEqual(['–', '–', '–', '0', '3']);
    });
});
