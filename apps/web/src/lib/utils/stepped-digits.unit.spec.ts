import { describe, expect, it } from 'vitest';
import { steppedDigits } from './stepped-digits';

const LIMITS = { min: 1, max: 72 };

describe('steppedDigits', () => {
    it.each([
        ['3', 'up', '4'],
        ['3', 'down', '2'],
        ['72', 'up', '72'],
        ['1', 'down', '1'],
        ['500', 'down', '72'],
        ['', 'up', '1'],
        ['1,5', 'up', '1,5'],
    ] as const)('goes from "%s" %s to "%s"', (text, direction, next) => {
        expect(steppedDigits(text, direction, LIMITS)).toBe(next);
    });
});
