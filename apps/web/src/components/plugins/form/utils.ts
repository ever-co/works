import { JsonSchemaType } from '@ever-works/plugin';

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

function sentenceWord(word: string): string {
    const isAcronym = word === word.toUpperCase();
    if (isAcronym) {
        return word;
    }
    return word.toLowerCase();
}

/**
 * Plugin settings schemas list a choice by its stored value only (no plugin schema declares
 * labels), so a dropdown shows the value made readable: "public-only" reads "Public only",
 * "acceptEdits" reads "Accept edits". The value saved stays the raw one.
 */
export function enumOptionLabel(value: unknown): string {
    const text = String(value);
    const words = text
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .split(/[-_\s]+/)
        .filter((word) => word.length > 0);
    if (words.length === 0) {
        return text;
    }
    const sentence = words.map(sentenceWord).join(' ');
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
