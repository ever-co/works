'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { getMissionSpendHistoryAction } from '@/app/actions/dashboard/missions';
import { Button } from '@/components/ui/button';
import { useDateTimeText } from '@/components/ui/show-datetime';
import type { MissionSpendHistory as SpendHistory } from '@/lib/api/missions';
import { formatMoneyCents } from '@/lib/utils/money';
import type { SpendMonth } from './MissionSpendChart';

const mutedText = 'text-xs text-text-muted dark:text-text-muted-dark';
const smallText = 'text-[11px] text-text-muted dark:text-text-muted-dark';

/** The months are counted from 00:00 UTC, which is still the month before in America. */
const SHORT_MONTH: Intl.DateTimeFormatOptions = { month: 'short', timeZone: 'UTC' };
const MONTH_AND_YEAR: Intl.DateTimeFormatOptions = {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
};

const MissionSpendChart = dynamic(
    () => import('./MissionSpendChart').then((chart) => chart.MissionSpendChart),
    { ssr: false, loading: () => <div className="h-32 w-full" /> },
);

/**
 * What the Mission spent in each of the last six months, under this month's budget. Only the owner
 * may read it, like the budget. Reads again when the amount in the budget above changes.
 */
export function MissionSpendHistory({
    missionId,
    currentSpendCents = null,
}: {
    missionId: string;
    currentSpendCents?: number | null;
}) {
    const t = useTranslations('dashboard.missionDetail.spendHistory');
    const [history, setHistory] = useState<SpendHistory | null>(null);
    const [hasFailed, setHasFailed] = useState(false);
    const latestRead = useRef(0);

    const read = useCallback(async () => {
        latestRead.current += 1;
        const thisRead = latestRead.current;
        const isOutdated = () => thisRead !== latestRead.current;
        setHasFailed(false);
        try {
            const answer = await getMissionSpendHistoryAction(missionId);
            if (isOutdated()) return;
            setHistory(answer);
        } catch {
            if (isOutdated()) return;
            setHasFailed(true);
        }
    }, [missionId]);

    useEffect(() => {
        void read();
        return () => {
            latestRead.current += 1;
        };
    }, [read, currentSpendCents]);

    const isLoading = history === null && !hasFailed;
    const hasSpend = history !== null && history.months.some((entry) => entry.spendCents > 0);
    const isEmpty = history !== null && !hasSpend;

    return (
        <div
            className="mt-5 border-t border-border/60 pt-4 dark:border-border-dark/60"
            data-testid="mission-spend-history"
        >
            <h3 className="mb-3 text-[11px] font-medium uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                {t('title')}
            </h3>
            {isLoading && <p className={mutedText}>{t('loading')}</p>}
            {isEmpty && <p className={mutedText}>{t('empty')}</p>}
            {hasSpend && <SpendMonths history={history} />}
            {hasFailed && (
                <div className="flex flex-wrap items-center gap-3" role="alert">
                    <p className="text-xs text-danger">{t('unavailable')}</p>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void read()}>
                        {t('tryAgain')}
                    </Button>
                </div>
            )}
        </div>
    );
}

function SpendMonths({ history }: { history: SpendHistory }) {
    const t = useTranslations('dashboard.missionDetail.spendHistory');
    const locale = useLocale();
    const dateTimeText = useDateTimeText();
    const { capCents, currency } = history;
    const amountText = (cents: number) => formatMoneyCents(cents, currency, locale);
    const months: SpendMonth[] = history.months.map(({ month, spendCents }) => {
        const firstDay = `${month}-01T00:00:00.000Z`;
        return {
            month,
            shortName: dateTimeText(firstDay, SHORT_MONTH),
            fullName: dateTimeText(firstDay, MONTH_AND_YEAR),
            spendCents,
        };
    });

    return (
        <div className="relative space-y-2">
            <MissionSpendChart
                months={months}
                capCents={capCents}
                currency={currency}
                spendLabel={t('spend')}
            />
            {capCents !== null && (
                <p className={`flex items-center gap-2 ${smallText}`}>
                    <span
                        className="w-4 shrink-0 border-t border-dashed border-current"
                        aria-hidden="true"
                    />
                    {t('capToday', { amount: amountText(capCents) })}
                </p>
            )}
            <p className={smallText}>{t('stillRunning')}</p>
            <div className="sr-only">
                <table>
                    <caption>{t('title')}</caption>
                    <thead>
                        <tr>
                            <th scope="col">{t('month')}</th>
                            <th scope="col">{t('spend')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {months.map((entry) => (
                            <tr key={entry.month}>
                                <th scope="row">{entry.fullName}</th>
                                <td>{amountText(entry.spendCents)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
