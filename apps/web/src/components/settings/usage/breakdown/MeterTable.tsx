'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatCents } from '@/lib/api/credits.shared';
import type { CostsByMeter, CostsMeterTotals } from '@/lib/api/costs.shared';
import { creditsAreListPrice } from './breakdown.shared';
import { NARROW_FIGURE, NARROW_NAME, NARROW_ROW, NARROW_TABLE } from './narrow-table';

const NUMBER_CELL = `py-3 ps-4 align-top text-end tabular-nums whitespace-nowrap ${NARROW_FIGURE}`;
const NUMBER_HEADING = `py-2 ps-4 text-end font-medium ${NARROW_FIGURE}`;
const MUTED = 'text-text-muted dark:text-text-muted-dark';

/** A figure nobody measured: a dash to the eye, the reason to a screen reader. */
function NotMeasured({ reason }: { reason: string }) {
    return (
        <>
            <span aria-hidden="true">—</span>
            <span className="sr-only">{reason}</span>
        </>
    );
}

function MeterRow({ meter }: { meter: CostsMeterTotals }) {
    const t = useTranslations('dashboard.settings.breakdown');
    const locale = useLocale();
    const count = new Intl.NumberFormat(locale);
    const isMeasured = meter.costCents !== null;
    const freeCalls = meter.cachedCalls + meter.failedCalls;
    const hasFreeCalls = meter.meter === 'credits' && freeCalls > 0;

    return (
        <tr
            role="row"
            data-testid={`breakdown-meter-${meter.meter}`}
            className={`border-b border-border/60 last:border-0 dark:border-border-dark/60 ${NARROW_ROW}`}
        >
            <th
                role="rowheader"
                scope="row"
                className={`min-w-48 py-3 text-start font-normal ${NARROW_NAME}`}
            >
                <span className="text-text dark:text-text-dark">
                    {t(`meters.${meter.meter}.name`)}
                </span>
                <span className={`mt-0.5 block text-xs ${MUTED}`}>
                    {t(`meters.${meter.meter}.help`)}
                </span>
                {!isMeasured && (
                    <span className={`mt-0.5 block text-xs ${MUTED}`} aria-hidden="true">
                        {t('meters.notMeasured')}
                    </span>
                )}
                {hasFreeCalls && (
                    <span className={`mt-0.5 block text-xs ${MUTED}`}>
                        {t('meters.free', { cached: meter.cachedCalls, failed: meter.failedCalls })}
                    </span>
                )}
                {meter.unconfirmedCalls > 0 && (
                    <span className={`mt-0.5 block text-xs ${MUTED}`}>
                        {t('meters.unconfirmed', { count: meter.unconfirmedCalls })}
                    </span>
                )}
            </th>
            <td role="cell" className={NUMBER_CELL}>
                {isMeasured && count.format(meter.credits)}
                {!isMeasured && <NotMeasured reason={t('meters.notMeasured')} />}
            </td>
            <td role="cell" className={NUMBER_CELL}>
                {meter.costCents !== null && formatCents(meter.costCents, 'usd', locale)}
                {!isMeasured && <NotMeasured reason={t('meters.notMeasured')} />}
            </td>
            <td role="cell" className={`${NUMBER_CELL} ${MUTED}`}>
                {count.format(meter.calls)}
            </td>
        </tr>
    );
}

/** The three kinds of cost, which never overlap, and what was recorded before they existed. */
export function MeterTable({ byMeter }: { byMeter: CostsByMeter }) {
    const t = useTranslations('dashboard.settings.breakdown');
    const locale = useLocale();
    const centsBeforeMeters = byMeter.preMeterResidual?.costCents ?? 0;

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
                                {t('columns.meter')}
                            </th>
                            <th role="columnheader" scope="col" className={NUMBER_HEADING}>
                                {t('columns.credits')}
                            </th>
                            <th role="columnheader" scope="col" className={NUMBER_HEADING}>
                                {t('columns.cost')}
                            </th>
                            <th role="columnheader" scope="col" className={NUMBER_HEADING}>
                                {t('columns.calls')}
                            </th>
                        </tr>
                    </thead>
                    <tbody role="rowgroup" className={NARROW_TABLE}>
                        {byMeter.meters.map((meter) => (
                            <MeterRow key={meter.meter} meter={meter} />
                        ))}
                    </tbody>
                </table>
            </div>
            {creditsAreListPrice(byMeter) && <p className={`text-xs ${MUTED}`}>{t('listPrice')}</p>}
            {centsBeforeMeters > 0 && (
                <p
                    data-testid="breakdown-before-meters"
                    className="rounded-lg border border-border bg-surface-secondary p-3 text-xs text-text-secondary dark:border-border-dark dark:bg-surface-secondary-dark dark:text-text-secondary-dark"
                >
                    {t('beforeMeters', {
                        amount: formatCents(centsBeforeMeters, 'usd', locale),
                    })}
                </p>
            )}
        </div>
    );
}
