import type { FormFieldDefinition } from '@/lib/api/types-only';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { isFieldShown } from './field-conditions';

type PluginConfig = Record<string, unknown>;

/** The labels of the number fields on the page whose text is not one number. */
export function unreadableFields(fields: FormFieldDefinition[], config: PluginConfig): string[] {
    const unreadable = fields.filter((field) => config[field.name] instanceof UnreadableNumber);
    const shown = unreadable.filter((field) => isFieldShown(field, config));
    const labels = shown.map((field) => field.label);
    return [...new Set(labels)];
}

/**
 * The settings of the pipeline as they are sent. It takes its own preset for a number that was
 * emptied, and for an unreadable one in a field that is no longer on the page.
 */
export function sentPluginConfig(config: PluginConfig): PluginConfig | undefined {
    const sent = Object.entries(config).filter(([, value]) => {
        const isUnreadable = value instanceof UnreadableNumber;
        return value !== null && !isUnreadable;
    });
    if (sent.length === 0) return undefined;
    return Object.fromEntries(sent);
}
