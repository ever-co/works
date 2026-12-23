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
