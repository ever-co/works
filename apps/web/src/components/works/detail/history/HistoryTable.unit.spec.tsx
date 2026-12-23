import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { WorkGenerationHistoryEntry } from '@/lib/api/types-only';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));

import { HistoryTable } from './HistoryTable';

function renderEntry(locale: string, durationInSeconds: number) {
    const entry = {
        id: 'entry-1',
        status: 'generated',
        activityType: 'generation',
        startedAt: '2026-08-01T12:00:00.000Z',
        createdAt: '2026-08-01T12:00:00.000Z',
        durationInSeconds,
    } as unknown as WorkGenerationHistoryEntry;

    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <HistoryTable entries={[entry]} locale={locale} />
        </NextIntlClientProvider>,
    );
}

describe('the duration of a generation', () => {
    it.each([
        ['en', 45, '45s'],
        ['en', 95, '1m 35s'],
        ['en', 3_725, '1h 2m'],
        ['de', 95, '1 Min. 35 Sek.'],
        ['de', 3_725, '1h 2 Min.'],
    ])('reads in %s for %s seconds', (locale, durationInSeconds, text) => {
        renderEntry(locale, durationInSeconds);

        expect(screen.getByText(text)).toBeInTheDocument();
    });
});
