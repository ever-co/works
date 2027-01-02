'use client';

import { useTranslations } from 'next-intl';
import {
    parseCapInput,
    sendsMoreAlone,
    type EmailApprovalChoice,
    type MailSentAlone,
} from '@/lib/agent-email-policy';

interface ApprovalOption<Choice extends EmailApprovalChoice> {
    value: Choice;
    label: string;
    /** What the choice stands for, also when a scope above decides. */
    sentAlone: MailSentAlone;
    /** What this choice means when it lets more mail leave alone. Asked before it counts. */
    confirmText?: string;
}

interface ApprovalFieldProps<Choice extends EmailApprovalChoice> {
    /** Unique on the page: it groups the radio buttons. */
    name: string;
    options: readonly ApprovalOption<Choice>[];
    value: Choice;
    onChange: (value: Choice) => void;
    /** The choice that waits for a yes. */
    confirming: Choice | null;
    onConfirmingChange: (choice: Choice | null) => void;
    hint?: string;
    disabled?: boolean;
}

/** Whether e-mail waits for a person. Used for one Agent and for a whole organization. */
export function EmailApprovalField<Choice extends EmailApprovalChoice>({
    name,
    options,
    value,
    onChange,
    confirming,
    onConfirmingChange,
    hint,
    disabled,
}: ApprovalFieldProps<Choice>) {
    const t = useTranslations('dashboard.agentsPage.email');
    const current = options.find((option) => option.value === value);
    const asked = options.find((option) => option.value === confirming);

    const choose = (next: ApprovalOption<Choice>) => {
        if (next.value === value) return;
        // Turning the gate off is the one irreversible-feeling choice here:
        // ask first, and only flip after an explicit yes.
        const sentAloneNow = current?.sentAlone ?? 'nothing';
        if (sendsMoreAlone(sentAloneNow, next.sentAlone)) {
            onConfirmingChange(next.value);
            return;
        }
        onConfirmingChange(null);
        onChange(next.value);
    };

    const turnApprovalOff = (choice: Choice) => {
        onChange(choice);
        onConfirmingChange(null);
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
                        onChange={() => choose(option)}
                    />
                    {option.label}
                </label>
            ))}
            {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
            {asked ? (
                <div
                    role="alertdialog"
                    aria-label={asked.confirmText}
                    className="space-y-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-200"
                >
                    <p>{asked.confirmText}</p>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            className="rounded-md border px-2 py-1"
                            onClick={() => onConfirmingChange(null)}
                        >
                            {t('policy.keepGate')}
                        </button>
                        <button
                            type="button"
                            className="rounded-md bg-red-700 px-2 py-1 text-white"
                            onClick={() => turnApprovalOff(asked.value)}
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
