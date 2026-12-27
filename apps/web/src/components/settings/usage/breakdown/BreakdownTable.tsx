'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatCents } from '@/lib/api/credits.shared';
import {
    formatSharePercent,
    type CostsBreakdown,
    type CostsBreakdownRow,
} from '@/lib/api/costs.shared';
import { rowKey, sharesAreOfCredits } from './breakdown.shared';
import { Button } from '@/components/ui/button';

interface BreakdownTableProps {
    breakdown: CostsBreakdown;
    /** Heading of the first column: what a row stands for. */
    nameHeading: string;
    renderName: (row: CostsBreakdownRow) => React.ReactNode;
    seeAllLabel: string;
    loading: boolean;
    onSeeAll: () => void;
}

const NUMBER_CELL = 'py-2 ps-4 text-end tabular-nums whitespace-nowrap';
const MUTED = 'text-text-muted dark:text-text-muted-dark';

/** Ranked spend with an exact last row for what is folded, and the total every share is part of. */
export function BreakdownTable({
    breakdown,
    nameHeading,
    renderName,
    seeAllLabel,
    loading,
    onSeeAll,
}: BreakdownTableProps) {
    const t = useTranslations('dashboard.settings.breakdown');
    const locale = useLocale();
    const count = new Intl.NumberFormat(locale);

    if (breakdown.rows.length === 0) {
        return <p className={`py-10 text-center text-xs ${MUTED}`}>{t('empty')}</p>;
    }

    const shareNote = sharesAreOfCredits(breakdown) ? t('shareOfCredits') : t('shareOfCost');

    return (
        <div className="space-y-3">
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr
                            className={`border-b border-border text-xs dark:border-border-dark ${MUTED}`}
                        >
                            <th scope="col" className="py-2 text-start font-medium">
                                {nameHeading}
                            </th>
                            <th scope="col" className="py-2 ps-4 text-end font-medium">
                                {t('columns.credits')}
                            </th>
                            <th scope="col" className="py-2 ps-4 text-end font-medium">
                                {t('columns.cost')}
                            </th>
                            <th scope="col" className="py-2 ps-4 text-end font-medium">
                                {t('columns.share')}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {breakdown.rows.map((row) => (
                            <tr
                                key={rowKey(row)}
                                data-testid="breakdown-row"
                                className="border-b border-border/60 dark:border-border-dark/60"
                            >
                                <th
                                    scope="row"
                                    className="max-w-56 py-2 text-start font-normal text-text dark:text-text-dark"
                                >
                                    <div dir="auto" className="truncate">
                                        {renderName(row)}
                                    </div>
                                </th>
                                <td className={NUMBER_CELL}>{count.format(row.credits)}</td>
                                <td className={NUMBER_CELL}>
                                    {formatCents(row.costCents, 'usd', locale)}
                                </td>
                                <td className={`${NUMBER_CELL} ${MUTED}`}>
                                    {formatSharePercent(row.sharePercent, locale)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr data-testid="breakdown-total" className="font-medium">
                            <th scope="row" className="py-2 text-start font-medium">
                                {t('total')}
                            </th>
                            <td className={NUMBER_CELL}>{count.format(breakdown.totalCredits)}</td>
                            <td className={NUMBER_CELL}>
                                {formatCents(breakdown.totalCostCents, 'usd', locale)}
                            </td>
                            <td />
                        </tr>
                    </tfoot>
                </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className={`text-xs ${MUTED}`}>{shareNote}</p>
                {breakdown.foldedCount > 0 && (
                    <Button variant="secondary" size="sm" disabled={loading} onClick={onSeeAll}>
                        {seeAllLabel}
                    </Button>
                )}
            </div>
        </div>
    );
}
