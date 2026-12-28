'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { KB_ORG_INHERITABLE_CLASSES, type KbDocumentClass } from '@ever-works/contracts';
import { useKbValueLabel } from '@/components/kb/use-kb-value-label';
import { Select } from '@/components/ui/select';
import { isInheritedByWorks } from '@/lib/kb/company-document';

interface CompanyDocumentTypeFieldProps {
    value: KbDocumentClass;
    onChange: (value: KbDocumentClass) => void;
    disabled?: boolean;
}

/** The type of a company document, with what it means for the Works under it. */
export function CompanyDocumentTypeField({
    value,
    onChange,
    disabled,
}: CompanyDocumentTypeFieldProps) {
    const t = useTranslations('dashboard.memoryPage.companyDocument');
    const valueLabel = useKbValueLabel();
    const fieldId = useId();
    const isInherited = isInheritedByWorks(value);
    // An uploaded file or a merged note has another type, and keeps it until
    // the person picks one of the three.
    const types: readonly KbDocumentClass[] = isInherited
        ? KB_ORG_INHERITABLE_CLASSES
        : [value, ...KB_ORG_INHERITABLE_CLASSES];
    return (
        <div>
            <label
                htmlFor={fieldId}
                className="mb-2 block text-xs font-medium text-text dark:text-text-dark"
            >
                {t('typeLabel')}
            </label>
            <Select
                id={fieldId}
                aria-label={t('typeLabel')}
                data-testid="company-document-type"
                value={value}
                disabled={disabled}
                onValueChange={(next) => onChange(next as KbDocumentClass)}
            >
                {types.map((type) => (
                    <option key={type} value={type}>
                        {valueLabel('type', type)}
                    </option>
                ))}
            </Select>
            <p className="mt-1.5 text-xs text-text-muted dark:text-text-muted-dark">
                {isInherited ? t('typeInherited') : t('stateMemoryOnly')}
            </p>
        </div>
    );
}
