'use client';

import { useTranslations } from 'next-intl';
import type { TargetSkillBinding } from '@/lib/api/skills';
import { cn } from '@/lib/utils/cn';
import { TargetSkillTitle } from './TargetSkillTitle';

interface Props {
    rows: TargetSkillBinding[];
    hasGeneration: boolean;
    className?: string;
}

/** The Skills of the whole account that reach this Work too. They are changed on their own page. */
export function AccountSkillsList({ rows, hasGeneration, className }: Props) {
    const t = useTranslations('dashboard.workSkills');

    return (
        <section className="space-y-3">
            <div>
                <h3 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('accountTitle')}
                </h3>
                <p className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark">
                    {t('accountHint')}
                </p>
            </div>
            <ul className={cn('divide-y divide-border/40 dark:divide-border-dark/40', className)}>
                {rows.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-start gap-3 p-4">
                        <TargetSkillTitle skill={row.skill} />
                        <div className="flex flex-wrap gap-1.5">
                            {hasGeneration && row.injectIntoGenerator && (
                                <UseChip text={t('generation')} />
                            )}
                            {row.injectIntoAgent && <UseChip text={t('allAgents')} />}
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}

function UseChip({ text }: { text: string }) {
    return (
        <span className="rounded-md border border-border px-2 py-0.5 text-xs text-text-secondary dark:border-border-dark dark:text-text-secondary-dark">
            {text}
        </span>
    );
}
