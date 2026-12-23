import { describe, expect, it } from 'vitest';
import { isolateLeftToRight } from './bidi';

describe('isolateLeftToRight', () => {
    it('wraps the value in a left-to-right isolate', () => {
        expect(isolateLeftToRight('04 / 2031')).toBe('\u206604 / 2031\u2069');
    });

    it('keeps the text between the marks unchanged', () => {
        const isolated = isolateLeftToRight('1.2 GB / 4 GB');
        expect(isolated.slice(1, -1)).toBe('1.2 GB / 4 GB');
    });
});
