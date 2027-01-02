import { describe, expect, it } from 'vitest';
import { formatGiB } from './virtual.shared';

describe('formatGiB', () => {
    it.each([
        ['en', '1.5 GB', '23 GB'],
        ['de', '1,5 GB', '23 GB'],
        ['ru', '1,5 ГБ', '23 ГБ'],
    ])('writes the memory of a host in %s', (locale, small, large) => {
        expect(formatGiB(1_536, locale)).toBe(small);
        expect(formatGiB(23_600, locale)).toBe(large);
    });

    it('has nothing to say about an unknown amount', () => {
        expect(formatGiB(null, 'en')).toBeNull();
    });
});
