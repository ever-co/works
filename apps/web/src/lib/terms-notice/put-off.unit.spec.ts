import { describe, expect, it } from 'vitest';
import { isPutOff, termsNoticeStorageKey } from './put-off';

const TERMS = { documentId: 'tos:ever-works', version: '1.2.0' };
const CHOSEN_AT = '2027-01-10T09:00:00.000Z';

describe('putting the notice off', () => {
    it.each([
        ['at once', '2027-01-10T09:00:00.000Z', true],
        ['almost three days later', '2027-01-13T08:59:59.000Z', true],
        ['three days later', '2027-01-13T09:00:00.000Z', false],
        ['on a clock that was set back', '2027-01-09T09:00:00.000Z', false],
    ])('%s', (_label, now, expected) => {
        expect(isPutOff(CHOSEN_AT, new Date(now))).toBe(expected);
    });

    it('hides nothing without a moment it can read', () => {
        expect(isPutOff(null, new Date(CHOSEN_AT))).toBe(false);
        expect(isPutOff('yesterday', new Date(CHOSEN_AT))).toBe(false);
    });

    it('is kept per person and per version', () => {
        const keys = [
            termsNoticeStorageKey('marie', TERMS),
            termsNoticeStorageKey('tomas', TERMS),
            termsNoticeStorageKey('marie', { ...TERMS, version: '1.3.0' }),
        ];

        expect(new Set(keys).size).toBe(3);
    });
});
