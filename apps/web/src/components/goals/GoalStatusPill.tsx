import { useTranslations } from 'next-intl';
import { StatusPill } from '@/components/work-agent';
import type { GoalStatus } from '@/lib/api/goals.shared';

/** The status of a Goal in the language of the page. */
export function GoalStatusPill({ status }: { status: string }) {
    const t = useTranslations('dashboard.goalsPage.statuses');
    const labels: Record<GoalStatus, string> = {
        draft: t('draft'),
        active: t('active'),
        paused: t('paused'),
        completed: t('completed'),
    };

    return <StatusPill status={status} labels={labels} />;
}
