import { createFormatter } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { durationUnitText } from '@/lib/hooks/use-duration-unit-text';
import { formatDuration } from './goal-loop-ui';

const english = durationUnitText(createFormatter({ locale: 'en' }));
const german = durationUnitText(createFormatter({ locale: 'de' }));

describe('the duration of a Goal session', () => {
    it.each([
        [12_400, '12s', '12 Sek.'],
        [252_000, '4m 12s', '4 Min. 12 Sek.'],
    ])('writes %s ms as %s, in German as %s', (value, inEnglish, inGerman) => {
        expect(formatDuration(value, english)).toBe(inEnglish);
        expect(formatDuration(value, german)).toBe(inGerman);
    });

    it('shows a dash for a session that never started', () => {
        expect(formatDuration(null, german)).toBe('—');
    });
});
