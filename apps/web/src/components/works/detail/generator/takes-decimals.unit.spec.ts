import { describe, expect, it } from 'vitest';
import type { FormFieldDefinition } from '@/lib/api/types-only';
import { takesDecimals } from './takes-decimals';

function numberField(rest: Partial<FormFieldDefinition>): FormFieldDefinition {
    return { name: 'number', type: 'number', label: 'Number', ...rest };
}

describe('takesDecimals', () => {
    it.each([
        ['a share', { validation: { min: 0, max: 1 } }],
        ['a share with a whole preset', { defaultValue: 1, validation: { min: 0, max: 1 } }],
        ['a preset with decimals', { defaultValue: 2.5, validation: { min: 1, max: 500 } }],
        ['a limit with decimals', { validation: { min: 0.5, max: 3 } }],
        ['a field of a plugin that says so', { validation: { min: 1, max: 500, decimals: true } }],
    ])('lets %s have decimals', (_, rest) => {
        expect(takesDecimals(numberField(rest))).toBe(true);
    });

    it.each([
        ['a count', { defaultValue: 50, validation: { min: 1, max: 250 } }],
        ['a count without a preset', { validation: { min: 1, max: 1000 } }],
        ['a field without limits', {}],
    ])('keeps %s to whole numbers', (_, rest) => {
        expect(takesDecimals(numberField(rest))).toBe(false);
    });
});
