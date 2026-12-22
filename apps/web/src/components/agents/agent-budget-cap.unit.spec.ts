import { describe, expect, it } from 'vitest';
import { capCentsToInput, capInputToCents } from './agent-budget-cap';

describe('capInputToCents', () => {
    it.each([
        ['50', 5000],
        ['50.00', 5000],
        [' 12.5 ', 1250],
        ['0.01', 1],
        ['0', 0],
        ['19.999', 2000],
    ])('reads %p as %p cents', (input, cents) => {
        expect(capInputToCents(input)).toBe(cents);
    });

    it.each(['', '   ', 'abc', '-1', '-0.01', 'Infinity', '1e400'])('refuses %p', (input) => {
        expect(capInputToCents(input)).toBeNull();
    });
});

describe('capCentsToInput', () => {
    it('shows a cap in dollars with two decimals', () => {
        expect(capCentsToInput(5000)).toBe('50.00');
        expect(capCentsToInput(1)).toBe('0.01');
        expect(capCentsToInput(0)).toBe('0.00');
    });

    it('leaves the field empty when there is no cap', () => {
        expect(capCentsToInput(null)).toBe('');
    });
});
