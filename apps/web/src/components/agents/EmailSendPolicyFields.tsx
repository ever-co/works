'use client';

import { useTranslations } from 'next-intl';
import { parseCapInput, type EmailApprovalChoice } from '@/lib/agent-email-policy';

interface ApprovalFieldProps<Choice extends EmailApprovalChoice> {
    /** Unique on the page: it groups the radio buttons. */
    name: string;
    options: readonly { value: Choice; label: string }[];
    value: Choice;
    onChange: (value: Choice) => void;
    /** What turning the approval off means here. Asked before the choice counts. */
    confirmText: string;
    isConfirming: boolean;
    onConfirmingChange: (isConfirming: boolean) => void;
    hint?: string;
    disabled?: boolean;
}

/** Whether e-mail waits for a person. Used for one Agent and for a whole organization. */
export function EmailApprovalField<Choice extends EmailApprovalChoice>({
    name,
    options,
    value,
    onChange,
    confirmText,
    isConfirming,
    onConfirmingChange,
    hint,
    disabled,
}: ApprovalFieldProps<Choice>) {
    const t = useTranslations('dashboard.agentsPage.email');
    const autoSend = options.find((option) => option.value === 'auto-send');

    const choose = (next: Choice) => {
        if (next === value) return;
        // Turning the gate off is the one irreversible-feeling choice here:
        // ask first, and only flip after an explicit yes.
        const turnsApprovalOff = next === autoSend?.value;
        onConfirmingChange(turnsApprovalOff);
        if (!turnsApprovalOff) onChange(next);
    };

    const turnApprovalOff = () => {
        if (autoSend) onChange(autoSend.value);
        onConfirmingChange(false);
    };

    return (
        <fieldset className="space-y-2" disabled={disabled}>
            <legend className="text-sm font-medium">{t('policy.modeLabel')}</legend>
            {options.map((option) => (
                <label key={option.value} className="flex items-center gap-2 text-sm">
                    <input
                        type="radio"
                        name={name}
                        value={option.value}
                        checked={value === option.value}
                        onChange={() => choose(option.value)}
                    />
                    {option.label}
                </label>
            ))}
            {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
            {isConfirming ? (
                <div
                    role="alertdialog"
                    aria-label={confirmText}
                    className="space-y-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-200"
                >
                    <p>{confirmText}</p>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            className="rounded-md border px-2 py-1"
                            onClick={() => onConfirmingChange(false)}
                        >
                            {t('policy.keepGate')}
                        </button>
                        <button
                            type="button"
                            className="rounded-md bg-red-700 px-2 py-1 text-white"
                            onClick={turnApprovalOff}
                        >
                            {t('policy.turnItOff')}
                        </button>
                    </div>
                </div>
            ) : null}
        </fieldset>
    );
}

interface LimitFieldsProps<Field extends string> {
    fields: readonly { key: Field; label: string; placeholder: string }[];
    values: Record<Field, string>;
    onChange: (field: Field, value: string) => void;
    /** Shown under a field that holds 0, which lifts the limit. */
    noLimitText?: string;
    disabled?: boolean;
}

/** The send limits as number fields: blank inherits, 0 lifts the limit. */
export function EmailLimitFields<Field extends string>({
    fields,
    values,
    onChange,
    noLimitText,
    disabled,
}: LimitFieldsProps<Field>) {
    return (
        <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((field) => {
                const limit = parseCapInput(values[field.key]);
                const liftsLimit = limit === 0;
                return (
                    <label key={field.key} className="space-y-1 text-sm">
                        <span className="block">{field.label}</span>
                        <input
                            inputMode="numeric"
                            value={values[field.key]}
                            placeholder={field.placeholder}
                            aria-invalid={limit === undefined}
                            disabled={disabled}
                            onChange={(e) => onChange(field.key, e.target.value)}
                            className="w-full rounded-md border px-3 py-1.5 text-sm disabled:opacity-60 aria-invalid:border-red-500"
                            data-testid={`email-cap-${field.key}`}
                        />
                        {noLimitText && liftsLimit ? (
                            <span className="block text-xs text-muted-foreground">
                                {noLimitText}
                            </span>
                        ) : null}
                    </label>
                );
            })}
        </div>
    );
}
