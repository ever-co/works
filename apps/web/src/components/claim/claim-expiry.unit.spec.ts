import { describe, expect, it } from 'vitest';
import { formatClaimExpiry } from './claim-expiry';

const LATE_ON_NEW_YEARS_EVE = '2026-12-31T23:30:00.000Z';

describe('formatClaimExpiry', () => {
    it('writes the date in the page language and names the time zone', () => {
        const english = formatClaimExpiry(LATE_ON_NEW_YEARS_EVE, 'en');

        expect(english).toContain('December 31, 2026');
        expect(english).toContain('11:30');
        expect(english).toContain('UTC');
    });

    it('writes an Arabic month name on an Arabic page', () => {
        const arabic = formatClaimExpiry(LATE_ON_NEW_YEARS_EVE, 'ar');

        expect(arabic).toContain('ديسمبر');
        expect(arabic).toContain('UTC');
    });

    it('keeps the day of the instant whatever zone the server runs in', () => {
        const german = formatClaimExpiry(LATE_ON_NEW_YEARS_EVE, 'de');

        expect(german).toContain('31. Dezember 2026');
        expect(german).toContain('23:30');
    });

    it('shows the raw value when it is not a date', () => {
        expect(formatClaimExpiry('soon', 'en')).toBe('soon');
    });
});
