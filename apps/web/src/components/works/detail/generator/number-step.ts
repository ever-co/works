import type { FormFieldDefinition } from '@/lib/api/types-only';

/**
 * The `step` of a number field. Without one a browser takes whole numbers only, and one number with
 * decimals keeps the whole form from being sent. A field takes decimals when it holds a share from
 * 0 to 1, or when its preset or one of its limits has them.
 */
export function numberStep({ defaultValue, validation }: FormFieldDefinition): 'any' | undefined {
    const { min, max } = validation ?? {};
    const isShare = max !== undefined && max <= 1;
    const numbers = [defaultValue, min, max].filter((value) => typeof value === 'number');
    const hasDecimals = numbers.some((value) => !Number.isInteger(value));
    if (isShare || hasDecimals) return 'any';
    return undefined;
}
