'use client';

import { useTranslations } from 'next-intl';
import { CalendarDays, List } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import type { SchedulesLayout } from './schedules-layout.shared';

const OPTIONS = [
    { layout: 'list', icon: List },
    { layout: 'calendar', icon: CalendarDays },
] as const;

/** The same schedules as a list or as a calendar. */
export function SchedulesLayoutSwitch({
    value,
    onChange,
}: {
    value: SchedulesLayout;
    onChange: (next: SchedulesLayout) => void;
}) {
    const t = useTranslations('dashboard.schedules.calendar.layout');
    return (
        <div
            role="group"
            aria-label={t('label')}
            className="inline-flex overflow-hidden rounded-md border border-border dark:border-border-dark"
        >
            {OPTIONS.map(({ layout, icon: Icon }) => (
                <button
                    key={layout}
                    type="button"
                    aria-pressed={value.layout === layout}
                    onClick={() => onChange({ ...value, layout })}
                    data-testid={`schedules-layout-${layout}`}
                    className={cn(
                        'inline-flex h-8 items-center gap-1.5 px-3 text-xs transition-colors',
                        value.layout === layout
                            ? 'bg-primary text-white'
                            : 'text-text-secondary hover:bg-surface-secondary dark:text-text-secondary-dark dark:hover:bg-surface-secondary-dark',
                    )}
                >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t(layout)}
                </button>
            ))}
        </div>
    );
}
