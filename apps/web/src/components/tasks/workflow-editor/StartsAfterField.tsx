'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { NumberedStep } from '@/lib/tasks/workflow-template-draft.shared';

/** The steps that have to be done before this one starts: a line that says it, and the choice under it. */
export function StartsAfterField({
    choices,
    chosen,
    disabled,
    onChange,
}: {
    choices: NumberedStep[];
    chosen: string[];
    disabled: boolean;
    onChange: (chosen: string[]) => void;
}) {
    const t = useTranslations('dashboard.workflowEditor');
    const [open, setOpen] = useState(false);

    const nameOf = ({ step, number }: NumberedStep): string => {
        const title = step.title.trim();
        if (title === '') return t('step', { number });
        return `${number}. ${title}`;
    };
    const chosenNames = choices.filter(({ step }) => chosen.includes(step.key)).map(nameOf);
    const summary = chosenNames.join(', ') || t('startsRightAway');

    const toggle = (key: string) => {
        if (chosen.includes(key)) {
            onChange(chosen.filter((other) => other !== key));
            return;
        }
        onChange([...chosen, key]);
    };

    if (choices.length === 0) {
        return (
            <div>
                <p className="mb-1 text-xs font-medium text-text dark:text-text-dark">
                    {t('startsAfter')}
                </p>
                <p className="py-2 text-sm text-text-muted dark:text-text-muted-dark">{summary}</p>
            </div>
        );
    }

    return (
        <div>
            <p className="mb-1 text-xs font-medium text-text dark:text-text-dark">
                {t('startsAfter')}
            </p>
            <button
                type="button"
                aria-expanded={open}
                disabled={disabled}
                onClick={() => setOpen((isOpen) => !isOpen)}
                data-testid="workflow-step-starts-after"
                className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-card-border bg-card px-3 py-1.5 text-start text-sm text-text disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/9 dark:bg-card-primary-dark dark:text-text-dark"
            >
                <span dir="auto" className="min-w-0 flex-1 wrap-anywhere">
                    {summary}
                </span>
                {open ? (
                    <ChevronDown className="size-4 shrink-0 text-text-muted" aria-hidden />
                ) : (
                    <ChevronRight
                        className="size-4 shrink-0 text-text-muted rtl:rotate-180"
                        aria-hidden
                    />
                )}
            </button>
            {open && (
                <ul className="mt-1 max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-card-border p-1 dark:border-white/9">
                    {choices.map((choice) => (
                        <li key={choice.step.key}>
                            <label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-text hover:bg-surface-secondary dark:text-text-dark dark:hover:bg-surface-secondary-dark">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 size-4 shrink-0"
                                    checked={chosen.includes(choice.step.key)}
                                    disabled={disabled}
                                    onChange={() => toggle(choice.step.key)}
                                />
                                <span dir="auto" className="min-w-0 wrap-anywhere">
                                    {nameOf(choice)}
                                </span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
