import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { WorkErrorPopup } from './WorkErrorPopup';

function renderPopup(message: string, locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <WorkErrorPopup workId="w1" message={message} />
        </NextIntlClientProvider>,
    );
}

describe('WorkErrorPopup', () => {
    it.each([
        ['en', 'Invalid API key', 'Configure AI provider'],
        ['de', 'Invalid API key', 'KI-Anbieter einrichten'],
        ['de', 'No connected account', 'GitHub verbinden'],
        ['de', 'Git credentials expired', 'Git-Einstellungen ändern'],
        ['de', 'Monthly budget reached', 'Nutzung und Budgets ansehen'],
        ['de', 'A plugin is off', 'Zu den Plugins'],
    ])('offers in %s where to fix "%s"', (locale, message, label) => {
        renderPopup(message, locale);
        expect(screen.getByRole('link', { name: label })).toBeInTheDocument();
    });

    it('names its copy button in German', () => {
        renderPopup('Invalid API key', 'de');
        expect(screen.getByTitle('Fehler kopieren')).toBeInTheDocument();
    });
});
