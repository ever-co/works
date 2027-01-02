'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { WorkKind } from '@ever-works/contracts';
import { Select } from '@/components/ui/select';
import { WORK_KIND_PRESENTATION } from '@/lib/work-kinds/catalog';
import { readWorkKindFilter } from '@/lib/work-kinds/kind-filter';

interface WorkKindFilterProps {
    /** `null` shows every type. */
    value: WorkKind | null;
    kinds: readonly WorkKind[];
    onChange: (kind: WorkKind | null) => void;
    className?: string;
}

/** Shows one type of Work at a time, named and drawn like the type badge on each card. */
export function WorkKindFilter({ value, kinds, onChange, className }: WorkKindFilterProps) {
    const t = useTranslations('dashboard.works.kindFilter');
    const tKind = useTranslations('dashboard.workKind');

    const icons = useMemo(() => {
        const entries = kinds.map((kind) => {
            const Icon = WORK_KIND_PRESENTATION[kind].icon;
            return [kind, <Icon key={kind} className="h-4 w-4 opacity-60" />] as const;
        });
        return Object.fromEntries(entries);
    }, [kinds]);

    return (
        <Select
            value={value ?? ''}
            onValueChange={(next) => onChange(readWorkKindFilter(next))}
            aria-label={tKind('label')}
            iconMap={icons}
            className={className}
            data-testid="works-kind-filter"
        >
            <option value="">{t('all')}</option>
            {kinds.map((kind) => (
                <option key={kind} value={kind} data-icon={kind}>
                    {tKind(kind)}
                </option>
            ))}
        </Select>
    );
}
