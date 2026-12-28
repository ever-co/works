'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { diffLines, foldUnchangedLines, type LineChange } from '@/lib/line-diff';

const SIGN: Record<LineChange, string> = { same: ' ', removed: '−', added: '+' };

const LINE_COLORS: Record<LineChange, string> = {
    same: 'text-text-secondary dark:text-text-secondary-dark',
    removed: 'bg-danger/10 text-text dark:text-text-dark',
    added: 'bg-success/10 text-text dark:text-text-dark',
};

/**
 * Two texts of one file, line by line. Each changed line has a sign as well as a colour, and the
 * legend says which text the sign stands for.
 */
export function TextDifference({
    before,
    after,
    beforeLabel,
    afterLabel,
}: {
    before: string;
    after: string;
    beforeLabel: string;
    afterLabel: string;
}) {
    const t = useTranslations('dashboard.agentsPage.instructionVersions');
    const rows = useMemo(() => foldUnchangedLines(diffLines(before, after)), [before, after]);

    if (before === after) {
        return (
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('noDifference')}</p>
        );
    }

    return (
        <div className="space-y-2">
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted dark:text-text-muted-dark">
                <span>
                    <span aria-hidden="true" className="me-1 font-mono text-danger">
                        {SIGN.removed}
                    </span>
                    {beforeLabel}
                </span>
                <span>
                    <span aria-hidden="true" className="me-1 font-mono text-success">
                        {SIGN.added}
                    </span>
                    {afterLabel}
                </span>
            </p>
            <ol
                dir="auto"
                tabIndex={0}
                className="max-h-80 overflow-auto rounded-md border border-border/60 dark:border-border-dark/60 py-1 font-mono text-xs"
                data-testid="text-difference"
            >
                {rows.map((row, index) => {
                    if (row.kind === 'fold') {
                        return (
                            <li
                                key={index}
                                className="px-3 py-0.5 text-text-muted dark:text-text-muted-dark"
                            >
                                {t('unchangedLines', { count: row.lines })}
                            </li>
                        );
                    }
                    const { change, text } = row.line;
                    return (
                        <li key={index} className={cn('flex gap-2 px-3', LINE_COLORS[change])}>
                            <span aria-hidden="true" className="w-3 shrink-0 select-none">
                                {SIGN[change]}
                            </span>
                            <span className="min-w-0 whitespace-pre-wrap break-words">
                                {change === 'removed' ? (
                                    <span className="sr-only">{beforeLabel}: </span>
                                ) : null}
                                {change === 'added' ? (
                                    <span className="sr-only">{afterLabel}: </span>
                                ) : null}
                                {text}
                            </span>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
