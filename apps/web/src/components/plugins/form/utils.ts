import { JsonSchemaType } from '@ever-works/plugin';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';

export function isType(schemaType: unknown, target: JsonSchemaType): boolean {
    if (!schemaType) return false;
    if (Array.isArray(schemaType)) {
        return schemaType.includes(target);
    }
    return schemaType === target;
}

export function getPrimaryType(schemaType: unknown): JsonSchemaType | null {
    if (!schemaType) return 'string'; // default fallback
    if (Array.isArray(schemaType)) {
        // Return first non-null type for unions, or null if only null
        const nonNull = schemaType.find((t) => t !== 'null');
        return nonNull || 'null';
    }
    return schemaType as JsonSchemaType;
}

export function choiceLabel(schema: PluginSettingsSchemaProperty, choice: unknown): string {
    const branch = schema.oneOf?.find((candidate) => candidate.const === choice);
    const title = branch?.title;
    if (title) {
        return title;
    }
    return String(choice);
}
