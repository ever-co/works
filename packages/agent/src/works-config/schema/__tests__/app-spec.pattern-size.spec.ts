import { RE2JS } from 're2js';
import {
    APP_SPEC_PATTERN_MAX_SIZE,
    appSpecPatternSize,
    isAppSpecPatternTooLarge,
} from '../app-spec.pattern-size';

describe('appSpecPatternSize', () => {
    it.each([
        ['^[0-9a-f]{64}$', 66],
        ['BEGIN (RSA )?PRIVATE KEY', 24],
        ['\\w{2,5}', 8],
        ['\\d{3,}', 4],
        ['(?:ab){10}', 40],
        ['[]a-z{9}]', 1],
        ['\\{9}', 3],
        ['\\Qa{9}\\E', 4],
        ['a\\Qbc\\E{500}', 502],
        ['a\\Q\\E{1000}', 1000],
        ['(?:a?)\\Q\\E\\Q\\E{100}', 400],
        ['(?i)abc', 3],
    ])('counts %s as %i steps', (pattern, expected) => {
        expect(appSpecPatternSize(pattern)).toBe(expected);
    });

    it.each([
        '^[A-Za-z0-9+/=]+$',
        '^https?://[^\\s/?#]+$',
        '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$',
        '^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$',
        '^(?<host>[a-z0-9-]{1,63})(?::\\d{2,5})?$',
        '((\\w{0,10}){0,10}){0,10}',
    ])('stays close to what the engine makes of %s', (pattern) => {
        const engineSize = RE2JS.compile(pattern).programSize();
        const difference = Math.abs(appSpecPatternSize(pattern) - engineSize);
        expect(difference).toBeLessThanOrEqual(engineSize * 0.5);
    });

    it('takes a pattern with long counts and leaves out one that multiplies them', () => {
        const longCounts = '^[\\w-]{1,1000}\\.[\\w-]{1,1000}\\.[\\w-]{1,1000}$';
        expect(isAppSpecPatternTooLarge(longCounts)).toBe(false);
        expect(isAppSpecPatternTooLarge('\\w{0,1000}'.repeat(6))).toBe(true);
        expect(isAppSpecPatternTooLarge('((((a{99}){99}){99}){99}){99}')).toBe(true);
        expect(appSpecPatternSize(`a{${APP_SPEC_PATTERN_MAX_SIZE}}`)).toBe(
            APP_SPEC_PATTERN_MAX_SIZE,
        );
    });

    it.each(['', '(', ')', '[', '{', '(((', 'a)b(c', '\\', '(?', '{3}'])(
        'gives a number for %p, which is no pattern of its own',
        (text) => {
            expect(Number.isSafeInteger(appSpecPatternSize(text))).toBe(true);
        },
    );
});
