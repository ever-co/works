'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { ComposioTriggerField } from '@/lib/api/plugins-capabilities/composio-triggers';
import type { TriggerDraft, TriggerFieldProblem } from './trigger-config';

interface TriggerFieldProps {
    field: ComposioTriggerField;
    value: unknown;
    problem?: TriggerFieldProblem;
    onChange: (value: unknown) => void;
}

function typedText(value: unknown): string {
    if (typeof value !== 'string') return '';
    return value;
}

function textOfDefault(field: ComposioTriggerField): string | undefined {
    if (field.defaultValue === undefined) return undefined;
    if (Array.isArray(field.defaultValue)) return field.defaultValue.join('\n');
    return String(field.defaultValue);
}

function useProblemText(problem: TriggerFieldProblem | undefined): string | undefined {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    if (problem === 'missing') return t('missing');
    if (problem === 'notANumber') return t('notANumber');
    if (problem === 'notJson') return t('notJson');
    return undefined;
}

function ChoiceField({ field, value, problem, onChange }: TriggerFieldProps) {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    const labelId = useId();
    const error = useProblemText(problem);
    const defaultText = textOfDefault(field);

    let unchosen = t('noChoice');
    if (defaultText !== undefined) unchosen = t('defaultChoice', { value: defaultText });

    return (
        <div role="group" aria-labelledby={labelId}>
            <span
                id={labelId}
                className="block text-sm font-medium text-text dark:text-text-dark mb-2"
            >
                {field.label}
            </span>
            <Select value={typedText(value)} onValueChange={onChange} aria-label={field.label}>
                <option value="">{unchosen}</option>
                {field.choices?.map((choice) => (
                    <option key={String(choice)} value={String(choice)}>
                        {String(choice)}
                    </option>
                ))}
            </Select>
            {error && <p className="mt-1.5 text-sm text-danger">{error}</p>}
            {!error && field.description && (
                <p dir="auto" className="mt-1.5 text-xs text-text-muted dark:text-text-muted-dark">
                    {field.description}
                </p>
            )}
        </div>
    );
}

function SwitchField({ field, value, onChange }: TriggerFieldProps) {
    let checked = field.defaultValue === true;
    if (typeof value === 'boolean') checked = value;
    return (
        <Switch
            checked={checked}
            onChange={onChange}
            label={field.label}
            helperText={field.description}
        />
    );
}

function LinesField({ field, value, problem, onChange }: TriggerFieldProps) {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    const isJson = field.kind === 'json';

    let hint = t('listHint');
    if (isJson) hint = t('jsonHint');
    if (field.description) hint = `${field.description} ${hint}`;

    return (
        <Textarea
            variant="form"
            rows={3}
            dir="auto"
            label={field.label}
            value={typedText(value)}
            placeholder={textOfDefault(field)}
            helperText={hint}
            error={useProblemText(problem)}
            onChange={(event) => onChange(event.currentTarget.value)}
            className={isJson ? 'font-mono' : undefined}
        />
    );
}

function TriggerField(props: TriggerFieldProps) {
    const { field, value, problem, onChange } = props;
    const error = useProblemText(problem);

    if (field.kind === 'choice') return <ChoiceField {...props} />;
    if (field.kind === 'boolean') return <SwitchField {...props} />;
    if (field.kind === 'list' || field.kind === 'json') return <LinesField {...props} />;
    if (field.kind === 'text') {
        return (
            <Input
                variant="form"
                dir="auto"
                label={field.label}
                value={typedText(value)}
                placeholder={textOfDefault(field)}
                helperText={field.description}
                error={error}
                onChange={(event) => onChange(event.currentTarget.value)}
            />
        );
    }
    return (
        <NumberInput
            variant="form"
            label={field.label}
            value={value}
            fallback={field.defaultValue}
            placeholder={textOfDefault(field)}
            isWhole={field.kind === 'integer'}
            helperText={field.description}
            error={error}
            onChange={onChange}
        />
    );
}

interface ComposioTriggerFieldsProps {
    fields: readonly ComposioTriggerField[];
    draft: TriggerDraft;
    problems: Record<string, TriggerFieldProblem>;
    onChange: (name: string, value: unknown) => void;
}

/** The settings of one event, each in the kind of field its values need. */
export function ComposioTriggerFields({
    fields,
    draft,
    problems,
    onChange,
}: ComposioTriggerFieldsProps) {
    return (
        <div className="space-y-4">
            {fields.map((field) => (
                <div key={field.name} data-problem={problems[field.name]}>
                    <TriggerField
                        field={field}
                        value={draft[field.name]}
                        problem={problems[field.name]}
                        onChange={(value) => onChange(field.name, value)}
                    />
                </div>
            ))}
        </div>
    );
}
