import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import type { ComputerSessionHolderView } from '@ever-works/contracts';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ComputerOverLimitState, ComputerStoppedBanner } from './ComputerStateCard';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const SINCE = '2026-09-13T08:55:00.000Z';
const LOCALES = ['en', 'de', 'ar', 'ja'];

function shownIn(locale: string): string {
    const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
    return format.format(new Date(SINCE));
}

function inLocale(locale: string, node: ReactElement): ReactElement {
    return (
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            {node}
        </NextIntlClientProvider>
    );
}

function session(since: string | null): ComputerSessionHolderView {
    return {
        sessionId: 'session-1',
        nodeId: 'node-1',
        openedByUserId: 'user-1',
        status: 'live',
        since,
    };
}

function overLimit(limit: number, since: string | null, scope: 'node' | 'organization' = 'node') {
    return (
        <ComputerOverLimitState
            nodeName="studio-imac"
            scope={scope}
            limit={limit}
            sessions={[session(since)]}
            onPickAnother={() => undefined}
        />
    );
}

describe('the times on the computer cards', () => {
    it.each(LOCALES)('shows when all computers were stopped in the %s format', (locale) => {
        render(inLocale(locale, <ComputerStoppedBanner reason="Maintenance" since={SINCE} />));
        const banner = screen.getByTestId('computer-stopped');
        expect(banner).toHaveTextContent('Maintenance');
        expect(banner.textContent).toContain(shownIn(locale));
        expect(banner.textContent).not.toContain(SINCE);
    });

    it.each(LOCALES)('shows since when a live view is open in the %s format', (locale) => {
        render(inLocale(locale, overLimit(2, SINCE)));
        const card = screen.getByTestId('computer-over-limit');
        expect(card.textContent).toContain(shownIn(locale));
        expect(card.textContent).not.toContain(SINCE);
    });

    it('shows a dash for an unknown time', () => {
        render(inLocale('en', <ComputerStoppedBanner reason={null} since={null} />));
        expect(screen.getByTestId('computer-stopped')).toHaveTextContent('since —');
    });

    it('leaves the time out of the server render, which has another time zone', () => {
        const banner = <ComputerStoppedBanner reason={null} since={SINCE} />;
        const serverRender = renderToString(inLocale('en', banner));
        expect(serverRender).toContain('All computers are stopped');
        expect(serverRender).not.toContain(shownIn('en'));
        expect(serverRender).not.toContain(SINCE);
    });
});

describe('the number of live views in the title', () => {
    it.each([
        ['en', 1, 'studio-imac already has 1 live view'],
        ['en', 3, 'studio-imac already has 3 live views'],
        ['de', 1, 'studio-imac hat bereits 1 Live-Ansicht'],
        ['de', 3, 'studio-imac hat bereits 3 Live-Ansichten'],
        ['ru', 1, 'На компьютере studio-imac уже открыта 1 прямая трансляция'],
        ['ru', 5, 'На компьютере studio-imac уже открыто 5 прямых трансляций'],
    ])('reads right in %s for %i', (locale, limit, title) => {
        render(inLocale(locale, overLimit(limit, null)));
        expect(screen.getByRole('heading').textContent).toBe(title);
    });

    it.each([
        [1, 'This workspace already has 1 live view'],
        [3, 'This workspace already has 3 live views'],
    ])('reads right for a workspace limit of %i', (limit, title) => {
        render(inLocale('en', overLimit(limit, null, 'organization')));
        expect(screen.getByRole('heading').textContent).toBe(title);
    });
});
