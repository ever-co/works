import { describe, expect, it } from 'vitest';
import { directionOfText, isolateLeftToRight } from './bidi';

describe('isolateLeftToRight', () => {
    it('wraps the value in a left-to-right isolate', () => {
        expect(isolateLeftToRight('04 / 2031')).toBe('\u206604 / 2031\u2069');
    });

    it('keeps the text between the marks unchanged', () => {
        const isolated = isolateLeftToRight('1.2 GB / 4 GB');
        expect(isolated.slice(1, -1)).toBe('1.2 GB / 4 GB');
    });
});

describe('directionOfText', () => {
    it.each([
        ['quarterly_report_2026.md', 'ltr'],
        ['Балконные растения', 'ltr'],
        ['حدائق الشرفات', 'rtl'],
        ['גינות מרפסת 2026', 'rtl'],
    ])('reads %s from its own side', (text, direction) => {
        expect(directionOfText(text)).toBe(direction);
    });

    it.each(['Work جديد', 'הגדרות Work', '42 / 100', ''])(
        'leaves "%s" in the direction of the page',
        (text) => {
            expect(directionOfText(text)).toBeUndefined();
        },
    );
});
