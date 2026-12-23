import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ActivityStatusBadge } from './ActivityStatusBadge';

/** A running or waiting status shines letter by letter, so the tests read the badge's whole text. */
function renderBadge(locale: string, status: string): HTMLElement {
    const { container } = render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <ActivityStatusBadge status={status} />
        </NextIntlClientProvider>,
    );
    return container;
}

describe('ActivityStatusBadge', () => {
    it.each([
        ['pending', 'Ausstehend'],
        ['in_progress', 'In Bearbeitung'],
        ['completed', 'Abgeschlossen'],
        ['failed', 'Fehlgeschlagen'],
        ['cancelled', 'Abgebrochen'],
    ])('names the status %s in the page language', (status, name) => {
        const badge = renderBadge('de', status);

        expect(badge).toHaveTextContent(name);
        expect(badge).not.toHaveTextContent(status.replaceAll('_', ' '));
    });

    it('uses the words of the status filter in Japanese', () => {
        expect(renderBadge('ja', 'completed')).toHaveTextContent('完了');
    });

    it('keeps a status the web does not know as the API wrote it', () => {
        expect(renderBadge('de', 'waiting_for_review')).toHaveTextContent('waiting for review');
    });
});
