'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LayoutTemplate, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import type { PickerOption } from '@/components/works/shared/work-template-picker-options';
import type { WorkTemplateChoices } from './use-work-template-choices';

/** How many templates show before "All templates". */
export const TEMPLATES_SHOWN_FIRST = 6;

interface WorkTemplateLineProps {
    choices: WorkTemplateChoices;
    /** The chosen template's slug; none means the kind's default template. */
    selectedSlug: string | null;
    onSelect: (option: PickerOption | null) => void;
}

function shownOptions(
    options: PickerOption[],
    selectedSlug: string | null,
    showsAll: boolean,
): PickerOption[] {
    if (showsAll) {
        return options;
    }
    const first = options.slice(0, TEMPLATES_SHOWN_FIRST);
    const selected = options.find((option) => option.slug === selectedSlug);
    if (!selected || first.includes(selected)) {
        return first;
    }
    return [...first.slice(0, TEMPLATES_SHOWN_FIRST - 1), selected];
}

/** The second line under the kind chips on `/new`: the templates a Work of that kind can start from. */
export function WorkTemplateLine({ choices, selectedSlug, onSelect }: WorkTemplateLineProps) {
    const t = useTranslations('dashboard.newPage.templates');
    const [showsAll, setShowsAll] = useState(false);

    if (choices.status === 'none') {
        return null;
    }
    if (choices.status === 'loading') {
        return (
            <p
                role="status"
                className="flex items-center gap-1.5 px-1 text-xs text-text-muted dark:text-text-muted-dark"
            >
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                {t('loading')}
            </p>
        );
    }
    if (choices.status === 'failed') {
        return (
            <p className="px-1 text-xs text-text-muted dark:text-text-muted-dark">
                {t('loadFailed')}{' '}
                <button
                    type="button"
                    onClick={choices.retry}
                    className="cursor-pointer font-medium text-text underline underline-offset-2 hover:no-underline dark:text-text-dark"
                >
                    {t('retry')}
                </button>
            </p>
        );
    }

    const { options } = choices;
    const selected = options.find((option) => option.slug === selectedSlug);
    const hasMore = options.length > TEMPLATES_SHOWN_FIRST;

    return (
        <div className="space-y-1.5" data-testid="new-template-line">
            <p
                id="new-template-label"
                className="px-1 text-xs font-medium text-text-secondary dark:text-text-secondary-dark"
            >
                {t('label')}
            </p>
            <div
                role="group"
                aria-labelledby="new-template-label"
                className="flex flex-wrap gap-1.5 px-1"
            >
                {shownOptions(options, selectedSlug, showsAll).map((option) => (
                    <TemplateChip
                        key={option.slug}
                        option={option}
                        selected={option.slug === selectedSlug}
                        onSelect={onSelect}
                    />
                ))}
                {hasMore && (
                    <button
                        type="button"
                        aria-expanded={showsAll}
                        onClick={() => setShowsAll(!showsAll)}
                        className="cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium text-text-secondary underline underline-offset-2 hover:text-text dark:text-text-secondary-dark dark:hover:text-text-dark"
                        data-testid="new-template-all"
                    >
                        {showsAll && t('showFewer')}
                        {!showsAll && t('showAll', { count: options.length })}
                    </button>
                )}
            </div>
            {selected?.description && (
                <p
                    dir="auto"
                    className="line-clamp-2 px-1 text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {selected.description}
                </p>
            )}
        </div>
    );
}

interface TemplateChipProps {
    option: PickerOption;
    selected: boolean;
    onSelect: (option: PickerOption | null) => void;
}

function TemplateChip({ option, selected, onSelect }: TemplateChipProps) {
    const t = useTranslations('dashboard.templateSelector');
    const toggle = () => {
        if (selected) {
            onSelect(null);
            return;
        }
        onSelect(option);
    };

    return (
        <button
            type="button"
            aria-pressed={selected}
            onClick={toggle}
            data-testid={`new-template-${option.slug}`}
            className={cn(
                'inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
                selected &&
                    'border-text bg-text text-white shadow-sm dark:border-white dark:bg-white dark:text-black',
                !selected &&
                    'border-border/60 bg-transparent text-text-secondary hover:border-border hover:bg-foreground/3 hover:text-text dark:border-white/10 dark:text-text-secondary-dark dark:hover:border-white/20 dark:hover:bg-white/5 dark:hover:text-text-dark',
            )}
        >
            <LayoutTemplate className="size-3.5 shrink-0" aria-hidden="true" />
            <span dir="auto" className="truncate">
                {option.name}
            </span>
            {option.isDefault && <span className="opacity-70">{t('defaultBadge')}</span>}
        </button>
    );
}
