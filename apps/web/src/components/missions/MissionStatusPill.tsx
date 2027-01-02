import { useTranslations } from 'next-intl';
import { StatusPill } from '@/components/work-agent';
import type { MissionStatus } from '@/lib/api/missions';

/** The status of a Mission in the language of the page. */
export function MissionStatusPill({ status }: { status: string }) {
    const t = useTranslations('dashboard.missionsPage.statuses');
    const labels: Record<MissionStatus, string> = {
        active: t('active'),
        paused: t('paused'),
        completed: t('completed'),
        failed: t('failed'),
    };

    return <StatusPill status={status} labels={labels} />;
}
