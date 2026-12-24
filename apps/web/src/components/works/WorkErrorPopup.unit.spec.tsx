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

    describe('a refused website repository', () => {
        const sentence =
            'Website repository mara-lind/bakery-website is also the website of another Work, so nothing was written to it.';

        function renderRefusal(locale: string, errorRepository: string | null) {
            render(
                <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
                    <WorkErrorPopup
                        workId="w1"
                        message={sentence}
                        errorCode="website_repository_shared"
                        errorRepository={errorRepository}
                    />
                </NextIntlClientProvider>,
            );
        }

        // The run's status carried only the English sentence, so the popup showed it in every language.
        it('says it in the page language, naming the repository', () => {
            renderRefusal('de', 'mara-lind/bakery-website');

            expect(
                screen.getByText(
                    'Das Repository der Website mara-lind/bakery-website ist auch die Website eines anderen Works, daher wurde nichts hineingeschrieben. Löschen Sie das andere Work, wenn es Ihnen gehört, oder erstellen Sie dieses Work unter einem anderen Namen neu, und führen Sie es dann erneut aus.',
                ),
            ).toBeInTheDocument();
            expect(screen.queryByText(sentence)).not.toBeInTheDocument();
        });

        it("keeps the run's own sentence when the status names no repository", () => {
            renderRefusal('de', null);

            expect(screen.getByText(sentence)).toBeInTheDocument();
        });
    });
});
