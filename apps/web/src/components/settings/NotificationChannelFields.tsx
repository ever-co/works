'use client';

import { useTranslations } from 'next-intl';
import type { ProviderField } from './notification-channel-providers';

interface Props {
    fields: readonly ProviderField[];
    values: Record<string, string>;
    onChange: (key: string, value: string) => void;
}

/** The delivery details of one provider, as inputs. */
export function NotificationChannelFields({ fields, values, onChange }: Props) {
    const t = useTranslations('notifications-v2.channels');

    function fieldPlaceholder(field: ProviderField): string | undefined {
        if (field.placeholderKey) return t(`fields.${field.placeholderKey}`);
        return field.placeholder;
    }

    /** Addresses, tokens and numbers read left to right in every language, a translated example does not. */
    function fieldDirection(field: ProviderField): 'ltr' | undefined {
        const showsTranslatedExample = Boolean(field.placeholderKey) && !values[field.key];
        if (showsTranslatedExample) return undefined;
        return 'ltr';
    }

    return (
        <>
            {fields.map((field) => (
                <label key={field.key} className="block space-y-1">
                    <span className="text-sm font-medium">{t(`fields.${field.labelKey}`)}</span>
                    <input
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        type={field.type === 'url' ? 'text' : field.type}
                        dir={fieldDirection(field)}
                        value={values[field.key] ?? ''}
                        onChange={(e) => onChange(field.key, e.target.value)}
                        placeholder={fieldPlaceholder(field)}
                    />
                </label>
            ))}
        </>
    );
}
