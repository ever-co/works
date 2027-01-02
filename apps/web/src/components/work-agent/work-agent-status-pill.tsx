import { useTranslations } from 'next-intl';
import type { WorkAgentRunStatus, WorkBuildRequestStatus } from '@/lib/api/work-agent';
import { StatusPill } from './status-pill';

/** The status of a build request or a run of the Work Agent in the language of the page. */
export function WorkAgentStatusPill({ status }: { status: string }) {
    const t = useTranslations('dashboard.settings.workAgent.statuses');
    const labels: Record<WorkBuildRequestStatus | WorkAgentRunStatus, string> = {
        pending: t('pending'),
        queued: t('queued'),
        planning: t('planning'),
        researching: t('researching'),
        generating: t('generating'),
        writing: t('writing'),
        running: t('running'),
        'waiting-for-approval': t('waiting-for-approval'),
        completed: t('completed'),
        canceled: t('canceled'),
        rejected: t('rejected'),
        failed: t('failed'),
    };

    return <StatusPill status={status} labels={labels} />;
}
