'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import {
    WORK_SITE_CONTENT_LIMITS as LIMITS,
    WORK_SITE_FEATURE_ICONS,
} from '@ever-works/contracts/api';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { CopyField } from './home-page-sections';
import { buttonOf, textOf, type CopyProblems, type CopyValues } from './home-page-draft';

const T = 'dashboard.workDetail.homePage';

/** Rows of a text field: room for the usual text, the rest scrolls. */
const ROWS = { paragraph: 3, lines: 5, paragraphs: 8 } as const;

interface CopyFieldProps {
    field: CopyField;
    value: unknown;
    error?: string;
    isReadOnly: boolean;
    onChange: (value: unknown) => void;
}

function IconField({ field, value, isReadOnly, onChange }: CopyFieldProps) {
    const t = useTranslations(T);
    const selectId = useId();
    const icon = textOf(value);
    const isKnown = (WORK_SITE_FEATURE_ICONS as readonly string[]).includes(icon);
    const isOther = icon !== '' && !isKnown;
    return (
        <div>
            <label
                htmlFor={selectId}
                className="mb-2 block text-xs font-medium text-text dark:text-text-dark"
            >
                {t(`fields.${field.label}`)}
            </label>
            <Select
                id={selectId}
                value={icon}
                onValueChange={onChange}
                disabled={isReadOnly}
                aria-label={t(`fields.${field.label}`)}
            >
                <option value="">{t('icons.none')}</option>
                {WORK_SITE_FEATURE_ICONS.map((name) => (
                    <option key={name} value={name}>
                        {t(`icons.${name}`)}
                    </option>
                ))}
                {isOther && <option value={icon}>{icon}</option>}
            </Select>
        </div>
    );
}

function ButtonField({ field, value, error, isReadOnly, onChange }: CopyFieldProps) {
    const t = useTranslations(T);
    const button = buttonOf(value);
    const isInvalid = error !== undefined;
    return (
        <fieldset className="min-w-0">
            <legend className="mb-2 text-xs font-medium text-text dark:text-text-dark">
                {t(`fields.${field.label}`)}
            </legend>
            <div className="grid grid-cols-1 gap-3 @lg/main:grid-cols-2">
                <Input
                    variant="form"
                    aria-label={`${t(`fields.${field.label}`)}: ${t('fields.buttonLabel')}`}
                    placeholder={t('fields.buttonLabel')}
                    value={button.label}
                    maxLength={LIMITS.line}
                    readOnly={isReadOnly}
                    aria-invalid={isInvalid}
                    onChange={(event) => onChange({ ...button, label: event.target.value })}
                />
                <Input
                    variant="form"
                    dir="ltr"
                    aria-label={`${t(`fields.${field.label}`)}: ${t('fields.buttonLink')}`}
                    placeholder="/contact"
                    value={button.href}
                    maxLength={LIMITS.address}
                    readOnly={isReadOnly}
                    aria-invalid={isInvalid}
                    onChange={(event) => onChange({ ...button, href: event.target.value })}
                />
            </div>
            {isInvalid && <p className="mt-1.5 text-sm text-danger">{error}</p>}
            {field.hasHelp && !isInvalid && (
                <p className="mt-1.5 text-xs text-text-muted dark:text-text-muted-dark">
                    {t(`help.${field.label}`)}
                </p>
            )}
        </fieldset>
    );
}

function CopyFieldInput(props: CopyFieldProps) {
    const t = useTranslations(T);
    const { field, value, error, isReadOnly, onChange } = props;
    let helperText: string | undefined;
    if (field.hasHelp) {
        helperText = t(`help.${field.label}`);
    }
    const shared = {
        label: t(`fields.${field.label}`),
        helperText,
        error,
        variant: 'form' as const,
        readOnly: isReadOnly,
        'aria-invalid': error !== undefined,
        'aria-required': field.isRequired === true,
        value: textOf(value),
    };
    switch (field.kind) {
        case 'icon':
            return <IconField {...props} />;
        case 'button':
            return <ButtonField {...props} />;
        case 'flag':
            return (
                <Checkbox
                    variant="form"
                    label={shared.label}
                    checked={value === true}
                    disabled={isReadOnly}
                    onChange={(event) => onChange(event.target.checked)}
                />
            );
        case 'line':
            return (
                <Input
                    {...shared}
                    maxLength={LIMITS.line}
                    onChange={(event) => onChange(event.target.value)}
                />
            );
        case 'paragraph':
            return (
                <Textarea
                    {...shared}
                    rows={ROWS.paragraph}
                    maxLength={LIMITS.paragraph}
                    onChange={(event) => onChange(event.target.value)}
                />
            );
        default:
            return (
                <Textarea
                    {...shared}
                    rows={ROWS[field.kind]}
                    onChange={(event) => onChange(event.target.value)}
                />
            );
    }
}

/** The fields of a card or of one entry. `path` is where their problems are listed. */
export function CopyFields({
    fields,
    values,
    path,
    problems,
    isReadOnly,
    onChange,
}: {
    fields: readonly CopyField[];
    values: CopyValues;
    path: string;
    problems: CopyProblems;
    isReadOnly: boolean;
    onChange: (values: CopyValues) => void;
}) {
    const t = useTranslations(T);
    const errorOf = (name: string) => {
        const problem = problems[`${path}.${name}`];
        if (!problem) {
            return undefined;
        }
        return t(`problems.${problem}`);
    };
    return (
        <div className="space-y-4">
            {fields.map((field) => (
                <CopyFieldInput
                    key={field.name}
                    field={field}
                    value={values[field.name]}
                    error={errorOf(field.name)}
                    isReadOnly={isReadOnly}
                    onChange={(value) => onChange({ ...values, [field.name]: value })}
                />
            ))}
        </div>
    );
}
