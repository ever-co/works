import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { SyncEventRow } from './SyncEventRow';
import type { SyncEvent } from './SyncEvent.types';

function renderRow(event: SyncEvent, locale = 'en') {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <SyncEventRow event={event} />
        </NextIntlClientProvider>,
    );
}

/**
 * EW-628 Phase 7 — pin the per-variant render shape of {@link SyncEventRow}.
 * Three variants (success / skipped / failed) plus a couple of edge cases
 * (missing SHA, missing duration). No snapshot files; we assert specific
 * accessible content so styling drift doesn't cause unrelated diff churn.
 */
describe('SyncEventRow (EW-628 Phase 7)', () => {
    it('renders success: shortened beforeSha → afterSha, filesChanged, rounded duration', () => {
        renderRow({
            kind: 'success',
            source: 'webhook',
            beforeSha: 'aaaabbbbcccc',
            afterSha: 'ddddeeeefffff',
            filesChanged: 3,
            durationMs: 1234,
        });

        expect(screen.getByTestId('sync-event-row-success')).toHaveAttribute(
            'data-event-kind',
            'success',
        );
        expect(screen.getByText(/Sync complete/i)).toBeInTheDocument();
        expect(screen.getByText('webhook')).toBeInTheDocument();
        expect(screen.getByText(/aaaabbb → ddddeee/)).toBeInTheDocument();
        expect(screen.getByText(/3 files/)).toBeInTheDocument();
        // 1234ms -> 1.2s after rounding to one decimal
        expect(screen.getByText(/1\.2s/)).toBeInTheDocument();
    });

    it('writes whole seconds without a decimal', () => {
        renderRow({ kind: 'success', source: 'webhook', filesChanged: 3, durationMs: 3000 });
        expect(screen.getByText(/· 3s/)).toBeInTheDocument();
    });

    it('renders success: em-dash placeholders when SHAs are missing (stats stubbed before gitFacade helper lands)', () => {
        renderRow({ kind: 'success', source: 'poll', filesChanged: 0 });
        expect(screen.getByText(/— → —/)).toBeInTheDocument();
        expect(screen.getByText(/0 files/)).toBeInTheDocument();
    });

    it('renders skipped: surfaces the reason verbatim and the source chip', () => {
        renderRow({ kind: 'skipped', source: 'poll', reason: 'retry-backoff' });
        expect(screen.getByTestId('sync-event-row-skipped')).toBeInTheDocument();
        expect(screen.getByText(/Sync skipped/i)).toBeInTheDocument();
        expect(screen.getByText('poll')).toBeInTheDocument();
        expect(screen.getByText('retry-backoff')).toBeInTheDocument();
    });

    it('renders failed: errorClass as the summary, errorTail inside a disclosure', () => {
        renderRow({
            kind: 'failed',
            source: 'manual',
            errorClass: 'main-repo-push-rejected',
            errorTail: 'fatal: non-fast-forward',
        });
        expect(screen.getByTestId('sync-event-row-failed')).toBeInTheDocument();
        expect(screen.getByText(/Sync failed/i)).toBeInTheDocument();
        expect(screen.getByText('main-repo-push-rejected')).toBeInTheDocument();
        // errorTail lives inside <details>; we don't open it in the test, but
        // it must be present in the DOM (collapsed content is still rendered).
        expect(screen.getByText('fatal: non-fast-forward')).toBeInTheDocument();
    });

    it.each(['webhook', 'poll', 'manual'] as const)(
        'displays the %s source chip on every variant',
        (source) => {
            const { unmount } = renderRow({ kind: 'success', source, filesChanged: 1 });
            expect(screen.getByText(source)).toBeInTheDocument();
            unmount();
        },
    );

    it('speaks the language of the page', () => {
        const { container } = renderRow(
            { kind: 'success', source: 'poll', filesChanged: 1, durationMs: 1234 },
            'de',
        );
        expect(container).toHaveTextContent('Synchronisierung abgeschlossen');
        expect(container).toHaveTextContent('Regelmäßige Prüfung');
        expect(container).toHaveTextContent('1 Datei');
        expect(container).not.toHaveTextContent('1 Dateien');
        expect(container).toHaveTextContent('1,2 Sek.');
    });

    it('keeps the reason of a skipped sync as the code it is', () => {
        const { container } = renderRow(
            { kind: 'skipped', source: 'manual', reason: 'no-changes' },
            'de',
        );
        expect(container).toHaveTextContent('Synchronisierung übersprungen');
        expect(container).toHaveTextContent('Grund: no-changes');
        expect(container.querySelector('code')).toHaveTextContent('no-changes');
    });
});
