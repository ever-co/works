'use client';

import { useTranslations } from 'next-intl';
import type { ModelCredentialField } from '@ever-works/contracts';
import { Input } from '@/components/ui/input';

interface CredentialFieldsProps {
    fields: readonly ModelCredentialField[];
    values: Record<string, string>;
    onChange: (values: Record<string, string>) => void;
    disabled: boolean;
}

/**
 * The secret fields a provider's own settings declare. They are only ever
 * written: a stored value never comes back, so the fields always start empty.
 */
export function CredentialFields({ fields, values, onChange, disabled }: CredentialFieldsProps) {
    const t = useTranslations('dashboard.settings.models');

    return (
        <div className="space-y-3">
            {fields.map((field) => (
                <div key={field.key}>
                    <Input
                        label={field.title}
                        type="password"
                        dir="ltr"
                        autoComplete="new-password"
                        spellCheck={false}
                        value={values[field.key] ?? ''}
                        disabled={disabled}
                        onChange={(event) =>
                            onChange({ ...values, [field.key]: event.target.value })
                        }
                        data-testid={`model-account-credential-${field.key}`}
                    />
                    {field.description && (
                        <p
                            dir="auto"
                            className="mt-1 text-xs text-text-muted dark:text-text-muted-dark"
                        >
                            {field.description}
                        </p>
                    )}
                </div>
            ))}
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('secretHelp')}</p>
        </div>
    );
}

/** The fields that were filled in, trimmed. */
export function filledCredentials(values: Record<string, string>): Record<string, string> {
    const filled: Record<string, string> = {};
    for (const [key, value] of Object.entries(values)) {
        const trimmed = value.trim();
        if (trimmed) filled[key] = trimmed;
    }
    return filled;
}
