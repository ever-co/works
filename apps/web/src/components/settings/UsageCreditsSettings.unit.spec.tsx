import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { UsageCreditsSettings } from './UsageCreditsSettings';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    usePathname: () => '/settings/usage',
}));

describe('Settings, Usage on a German page', () => {
    it('names the months in German in the list, also in the hint of the export', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <UsageCreditsSettings
                    initialPeriod="2026-03"
                    initialTotals={null}
                    initialByDay={null}
                    initialByModel={null}
                    initialByAgent={null}
                    initialByWork={null}
                    accountWide={null}
                />
            </NextIntlClientProvider>,
        );
        expect(screen.getByRole('option', { name: 'März 2026' })).toBeInTheDocument();
        expect(screen.getByTestId('usage-export-csv').title).toContain('März 2026');
    });
});
