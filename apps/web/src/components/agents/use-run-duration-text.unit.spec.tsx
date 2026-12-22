import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { useRunDurationText } from './use-run-duration-text';

function durationTextIn(locale: string) {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale={locale} messages={{}}>
            {children}
        </NextIntlClientProvider>
    );
    return renderHook(() => useRunDurationText(), { wrapper }).result.current;
}

const MINUTE = 60_000;

describe('useRunDurationText', () => {
    it.each([
        [9_999, '9s'],
        [3 * MINUTE + 20_000, '3m 20s'],
        [125 * MINUTE, '2h 5m'],
        [-1, '—'],
        [Number.NaN, '—'],
    ])('keeps the English text of a run of %s ms', (ms, text) => {
        expect(durationTextIn('en').run(ms)).toBe(text);
    });

    it('keeps the milliseconds of a short tool call', () => {
        const { toolCall } = durationTextIn('en');

        expect(toolCall(42.4)).toBe('42ms');
        expect(toolCall(61_000)).toBe('1m 1s');
    });

    it('gives a row of the Activity table one unit with a decimal', () => {
        const { activityRow } = durationTextIn('en');

        expect(activityRow(null)).toBe('—');
        expect(activityRow(850)).toBe('850ms');
        expect(activityRow(1_000)).toBe('1.0s');
        expect(activityRow(12_345)).toBe('12.3s');
    });

    it('uses the units and the decimal sign of the page', () => {
        const german = durationTextIn('de');

        expect(german.run(3 * MINUTE + 20_000)).toBe('3 Min. 20 Sek.');
        expect(german.activityRow(12_345)).toMatch(/^12,3\s/);
    });
});
