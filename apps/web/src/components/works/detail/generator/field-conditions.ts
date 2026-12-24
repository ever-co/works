import type { FormFieldDefinition } from '@/lib/api/types-only';

type FieldValues = Record<string, unknown>;

interface FieldCondition {
    field: string;
    operator: string;
    value: unknown;
}

function isMet(condition: FieldCondition, values: FieldValues): boolean {
    const currentValue = values[condition.field];
    switch (condition.operator) {
        case 'eq':
            return currentValue === condition.value;
        case 'neq':
        case 'ne':
            return currentValue !== condition.value;
        case 'gt':
            return typeof currentValue === 'number' && currentValue > (condition.value as number);
        case 'gte':
            return typeof currentValue === 'number' && currentValue >= (condition.value as number);
        case 'lt':
            return typeof currentValue === 'number' && currentValue < (condition.value as number);
        case 'lte':
            return typeof currentValue === 'number' && currentValue <= (condition.value as number);
        case 'contains':
            return String(currentValue).includes(String(condition.value));
        case 'not_contains':
            return !String(currentValue).includes(String(condition.value));
        case 'in':
            return Array.isArray(condition.value) && condition.value.includes(currentValue);
        default:
            return true;
    }
}

/** A field with several conditions is shown when all of them are met. */
export function isFieldShown(field: FormFieldDefinition, values: FieldValues): boolean {
    if (!field.showIf) return true;
    const conditions = Array.isArray(field.showIf) ? field.showIf : [field.showIf];
    return conditions.every((condition) => isMet(condition, values));
}
