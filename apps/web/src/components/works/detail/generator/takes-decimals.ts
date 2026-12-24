import type { FormFieldDefinition } from '@/lib/api/types-only';

/**
 * A number field of a pipeline takes whole numbers, unless the plugin says otherwise, or it holds a
 * share from 0 to 1, or its preset or one of its limits has decimals.
 */
export function takesDecimals({ defaultValue, validation }: FormFieldDefinition): boolean {
    const { min, max, decimals = false } = validation ?? {};
    const isShare = max !== undefined && max <= 1;
    const numbers = [defaultValue, min, max].filter((value) => typeof value === 'number');
    const hasDecimals = numbers.some((value) => !Number.isInteger(value));
    return decimals || isShare || hasDecimals;
}
