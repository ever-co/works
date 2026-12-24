import { describe, expect, it } from 'vitest';
import type { FormFieldDefinition } from '@/lib/api/types-only';
import { numberStep } from './number-step';

function numberField(rest: Partial<FormFieldDefinition>): FormFieldDefinition {
    return { name: 'number', type: 'number', label: 'Number', ...rest };
}

describe('numberStep', () => {
    it.each([
        ['a share', { validation: { min: 0, max: 1 } }],
        ['a share with a whole preset', { defaultValue: 1, validation: { min: 0, max: 1 } }],
        ['a preset with decimals', { defaultValue: 2.5, validation: { min: 1, max: 500 } }],
        ['a limit with decimals', { validation: { min: 0.5, max: 3 } }],
    ])('lets %s have decimals', (_, rest) => {
        expect(numberStep(numberField(rest))).toBe('any');
    });

    it.each([
        ['a count', { defaultValue: 50, validation: { min: 1, max: 250 } }],
        ['a count without a preset', { validation: { min: 1, max: 1000 } }],
        ['a field without limits', {}],
    ])('keeps %s to whole numbers', (_, rest) => {
        expect(numberStep(numberField(rest))).toBeUndefined();
    });
});
