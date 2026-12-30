import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { readAgentRunDays, type AgentRunDays } from '@/lib/api/agent-overview';
import { ROUTES } from '@/lib/constants';
import { AgentOverviewCard, AgentOverviewFailure } from './AgentOverviewCard';
import { AgentRunsChart } from './AgentRunsChart';

export async function AgentRunActivity({ agentId }: { agentId: string }) {
    const activity = await readAgentRunDays(agentId);
    return <RunActivityCard agentId={agentId} activity={activity} />;
}

/** `null` stands for runs that could not be read. */
export function RunActivityCard({
    agentId,
    activity,
}: {
    agentId: string;
    activity: AgentRunDays | null;
}) {
    const t = useTranslations('dashboard.agentsPage.work');
    const allRuns = (
        <Link
            href={ROUTES.DASHBOARD_AGENT_ACTIVITY(agentId)}
            className="text-xs text-primary hover:underline"
        >
            {t('allRuns')}
        </Link>
    );
    return (
        <AgentOverviewCard title={t('runsTitle')} action={allRuns} testId="agent-run-activity">
            {activity ? (
                <AgentRunsChart days={activity.days} isIncomplete={activity.isIncomplete} />
            ) : (
                <AgentOverviewFailure message={t('runsFailed')} />
            )}
        </AgentOverviewCard>
    );
}
