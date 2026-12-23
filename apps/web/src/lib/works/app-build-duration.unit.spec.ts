import { createFormatter } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { durationUnitText } from '@/lib/hooks/use-duration-unit-text';
import { formatAppBuildDuration } from './app-builds.shared';

const english = durationUnitText(createFormatter({ locale: 'en' }));
const german = durationUnitText(createFormatter({ locale: 'de' }));

describe('the duration of an App build', () => {
    it.each([
        [45, '45s', '45 Sek.'],
        [250, '4m 10s', '4 Min. 10 Sek.'],
        [3_720, '1h 2m', '1h 2 Min.'],
    ])('writes %s s as %s, in German as %s', (value, inEnglish, inGerman) => {
        expect(formatAppBuildDuration(value, english)).toBe(inEnglish);
        expect(formatAppBuildDuration(value, german)).toBe(inGerman);
    });

    it('is empty for a build without a duration', () => {
        expect(formatAppBuildDuration(null, german)).toBe('');
    });
});
