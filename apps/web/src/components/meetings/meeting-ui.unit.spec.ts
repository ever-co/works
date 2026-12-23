import { createFormatter } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { durationUnitText } from '@/lib/hooks/use-duration-unit-text';
import { formatDuration } from './meeting-ui';

const english = durationUnitText(createFormatter({ locale: 'en' }));
const german = durationUnitText(createFormatter({ locale: 'de' }));

describe('the length of a meeting', () => {
    it.each([
        [0, '0m', '0 Min.'],
        [35, '35m', '35 Min.'],
        [60, '1h', '1h'],
        [95, '1h 35m', '1h 35 Min.'],
    ])('writes %s minutes as %s, in German as %s', (value, inEnglish, inGerman) => {
        expect(formatDuration(value, english)).toBe(inEnglish);
        expect(formatDuration(value, german)).toBe(inGerman);
    });

    it('shows a dash for a meeting without an end', () => {
        expect(formatDuration(null, german)).toBe('—');
    });
});
