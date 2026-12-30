'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { WorkBudgetStop, WorkCap } from '@/lib/budgets/work-budget-stop';
import { ROUTES } from '@/lib/constants';
import { formatMoneyCents } from '@/lib/utils/money';

interface WorkBudgetStopLineProps {
    stop: WorkBudgetStop;
    /** The name of the plugin a cap is for, as the chat lists it. */
    pluginName?: string;
}

/** Says which cap of a Work stopped the chat and until when, and opens the page that raises it. */
export function WorkBudgetStopLine({ stop, pluginName }: WorkBudgetStopLineProps) {
    const t = useTranslations('dashboard.aiChat.workBudget');
    const locale = useLocale();
    const { cap, resetsAt } = stop;

    const reached = (workCap: WorkCap | null): string => {
        if (workCap === null) return t('general');
        const values = {
            work: workCap.workName,
            cap: formatMoneyCents(workCap.capCents, workCap.currency, locale),
        };
        if (!workCap.pluginId) return t('stopped', values);
        return t('stoppedPlugin', { ...values, plugin: pluginName ?? workCap.pluginId });
    };

    return (
        <span data-testid="work-budget-stop">
            {reached(cap)}
            {resetsAt && <> {t('resets', { date: dayOf(resetsAt, locale) })}</>}
            {cap?.canRaiseCap && (
                <>
                    {' '}
                    <Link
                        href={ROUTES.DASHBOARD_WORK_SETTINGS_BUDGETS(cap.workId)}
                        className="font-medium underline"
                    >
                        {t('raise')}
                    </Link>
                </>
            )}
        </span>
    );
}

/** Periods of a cap begin at midnight UTC, so the day is the one in UTC too. */
function dayOf(isoTime: string, locale: string): string {
    const format = new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
    });
    return format.format(new Date(isoTime));
}
