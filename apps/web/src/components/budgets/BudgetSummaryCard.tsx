'use client';

import { AlertOctagon } from 'lucide-react';
import { shownShareOfCap } from '@ever-works/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoneyCents } from '@/lib/utils/money';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import { fixedText } from '@/lib/utils/number-text';
import type { OwnerBudgetSummary } from '@/lib/api/missions';

export interface BudgetSummaryCardProps {
    summary: OwnerBudgetSummary;
    fallbackEmpty?: boolean;
}

/** A budget month starts at 00:00 UTC, which is still the month before in America. */
const MONTH_AND_YEAR: Intl.DateTimeFormatOptions = {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
};

export function BudgetSummaryCard({ summary }: BudgetSummaryCardProps) {
    const t = useTranslations('dashboard.budgetSummary');
    const locale = useLocale();
    const dateTimeText = useDateTimeText();
    const hasCap = summary.capCents !== null;
    const percent = summary.percentUsed ?? 0;
    const clampedPercent = Math.max(0, Math.min(100, percent));
    const overCap = hasCap && percent > 100;
    const shownPercent = shownShareOfCap(summary.currentSpendCents, summary.capCents ?? 0, 1);
    const barTone = summary.blocked ? 'bg-danger' : percent >= 90 ? 'bg-warning' : 'bg-info';

    return (
        <div className="space-y-4">
            {/* Period label */}
            <p className="text-[11px] font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-wide">
                {dateTimeText(summary.periodStart, MONTH_AND_YEAR)}
            </p>

            {/* Spend + Cap stats */}
            <div className="flex items-stretch divide-x divide-border/60 dark:divide-border-dark/60">
                <div className="flex-1 pe-4 min-w-0">
                    <p className="text-[11px] text-text-muted dark:text-text-muted-dark mb-1">
                        {t('currentSpend')}
                    </p>
                    <p className="text-xl font-semibold text-text dark:text-text-dark tabular-nums truncate">
                        {formatMoneyCents(summary.currentSpendCents, summary.currency, locale)}
                    </p>
                </div>
                <div className="flex-1 ps-4 min-w-0">
                    <p className="text-[11px] text-text-muted dark:text-text-muted-dark mb-1">
                        {t('cap')}
                    </p>
                    {hasCap ? (
                        <p className="text-xl font-semibold text-text dark:text-text-dark tabular-nums truncate">
                            {formatMoneyCents(summary.capCents ?? 0, summary.currency, locale)}
                        </p>
                    ) : (
                        <p className="text-sm italic text-text-muted dark:text-text-muted-dark">
                            {t('noCap')}
                        </p>
                    )}
                </div>
            </div>

            {/* Progress bar */}
            {hasCap && (
                <div className="space-y-2">
                    <div className="h-0.5 rounded-full bg-surface-secondary dark:bg-surface-secondary-dark overflow-hidden">
                        <div
                            className={cn(
                                'h-full rounded-full transition-all duration-500',
                                barTone,
                            )}
                            style={{ width: `${clampedPercent}%` }}
                        />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] tabular-nums text-text-muted dark:text-text-muted-dark">
                            {t('percentUsed', { percent: fixedText(shownPercent, 1, locale) })}
                        </span>
                        <div className="flex items-center gap-1.5">
                            {summary.blocked && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger">
                                    <AlertOctagon className="w-3 h-3" />
                                    {t('blocked')}
                                </span>
                            )}
                            {overCap && !summary.blocked && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
                                    {t('overCap')}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
