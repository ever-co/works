'use client';

import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { HomeDecisionOption } from '@ever-works/contracts';

interface DecisionOptionsProps {
    title: string;
    options: HomeDecisionOption[];
    isAnswering: boolean;
    onChoose: (optionId: string) => void;
}

/**
 * The choices a decision came with, one button each. The labels are written by
 * the Agent and render as plain text; a long one wraps inside its button.
 */
export function DecisionOptions({ title, options, isAnswering, onChoose }: DecisionOptionsProps) {
    const t = useTranslations('dashboard.home.needsYou');

    if (isAnswering) {
        return (
            <span
                role="status"
                className="inline-flex min-h-8 items-center gap-1.5 text-xs text-text-secondary dark:text-text-secondary-dark"
            >
                <LoaderCircle
                    aria-hidden="true"
                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                />
                {t('answering')}
            </span>
        );
    }

    return (
        <div
            role="group"
            aria-label={t('answerGroup', { title })}
            className="flex min-w-0 max-w-full flex-wrap gap-1.5"
        >
            {options.map((option) => (
                <button
                    key={option.id}
                    type="button"
                    dir="auto"
                    onClick={() => onChoose(option.id)}
                    className="min-h-8 min-w-11 max-w-full rounded-md border border-border/60 bg-surface-secondary px-2.5 py-1 text-xs font-medium break-words whitespace-normal text-text hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-white/12 dark:bg-white/6 dark:text-text-dark dark:hover:border-white/24"
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}
