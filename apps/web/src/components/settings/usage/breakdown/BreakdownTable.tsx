'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatCents } from '@/lib/api/credits.shared';
import {
    formatSharePercent,
    type CostsBreakdown,
    type CostsBreakdownRow,
} from '@/lib/api/costs.shared';
import { rowKey, shareBase } from './breakdown.shared';
import { Button } from '@/components/ui/button';
import { NARROW_FIGURE, NARROW_NAME, NARROW_ROW, NARROW_TABLE } from './narrow-table';

interface BreakdownTableProps {
    breakdown: CostsBreakdown;
    /** Heading of the first column: what a row stands for. */
    nameHeading: string;
    renderName: (row: CostsBreakdownRow) => React.ReactNode;
    seeAllLabel: string;
    loading: boolean;
    onSeeAll: () => void;
}

const NUMBER_CELL = `py-2 ps-4 text-end tabular-nums whitespace-nowrap ${NARROW_FIGURE}`;
const NUMBER_HEADING = `py-2 ps-4 text-end font-medium ${NARROW_FIGURE}`;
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

    const shareNote = t(shareBase(breakdown));

    return (
        <div className="space-y-3">
            <div className="@container overflow-x-auto">
                <table role="table" className={`w-full text-sm ${NARROW_TABLE}`}>
                    <thead role="rowgroup" className={NARROW_TABLE}>
                        <tr
                            role="row"
                            className={`border-b border-border text-xs dark:border-border-dark ${MUTED} ${NARROW_ROW}`}
                        >
                            <th
                                role="columnheader"
                                scope="col"
                                className={`py-2 text-start font-medium ${NARROW_NAME}`}
                            >
                                {nameHeading}
                            </th>
                            <th role="columnheader" scope="col" className={NUMBER_HEADING}>
                                {t('columns.credits')}
                            </th>
                            <th role="columnheader" scope="col" className={NUMBER_HEADING}>
                                {t('columns.cost')}
                            </th>
                            <th role="columnheader" scope="col" className={NUMBER_HEADING}>
                                {t('columns.share')}
                            </th>
                        </tr>
                    </thead>
                    <tbody role="rowgroup" className={NARROW_TABLE}>
                        {breakdown.rows.map((row) => (
                            <tr
                                role="row"
                                key={rowKey(row)}
                                data-testid="breakdown-row"
                                className={`border-b border-border/60 dark:border-border-dark/60 ${NARROW_ROW}`}
                            >
                                <th
                                    role="rowheader"
                                    scope="row"
                                    className={`min-w-28 max-w-56 py-2 text-start font-normal text-text dark:text-text-dark ${NARROW_NAME}`}
                                >
                                    <div dir="auto" className="break-words">
                                        {renderName(row)}
                                    </div>
                                </th>
                                <td role="cell" className={NUMBER_CELL}>
                                    {count.format(row.credits)}
                                </td>
                                <td role="cell" className={NUMBER_CELL}>
                                    {formatCents(row.costCents, 'usd', locale)}
                                </td>
                                <td role="cell" className={`${NUMBER_CELL} ${MUTED}`}>
                                    {formatSharePercent(row.sharePercent, locale)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot role="rowgroup" className={NARROW_TABLE}>
                        <tr
                            role="row"
                            data-testid="breakdown-total"
                            className={`font-medium ${NARROW_ROW}`}
                        >
                            <th
                                role="rowheader"
                                scope="row"
                                className={`py-2 text-start font-medium ${NARROW_NAME}`}
                            >
                                {t('total')}
                            </th>
                            <td role="cell" className={NUMBER_CELL}>
                                {count.format(breakdown.totalCredits)}
                            </td>
                            <td role="cell" className={NUMBER_CELL}>
                                {formatCents(breakdown.totalCostCents, 'usd', locale)}
                            </td>
                            <td role="cell" />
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
