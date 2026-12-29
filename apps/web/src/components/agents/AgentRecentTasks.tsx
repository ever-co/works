import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { readAgentRecentTasks } from '@/lib/api/agent-overview';
import type { Task } from '@/lib/api/tasks';
import { ROUTES } from '@/lib/constants';
import { AgentOverviewCard, AgentOverviewFailure } from './AgentOverviewCard';

export async function AgentRecentTasks({ agentId }: { agentId: string }) {
    const tasks = await readAgentRecentTasks(agentId);
    return <RecentTasksCard tasks={tasks} />;
}

/** `null` stands for a list that could not be read. */
export function RecentTasksCard({ tasks }: { tasks: Task[] | null }) {
    const t = useTranslations('dashboard.agentsPage.work');
    return (
        <AgentOverviewCard title={t('recentTitle')} testId="agent-recent-tasks">
            <RecentTasksContent tasks={tasks} />
        </AgentOverviewCard>
    );
}

function RecentTasksContent({ tasks }: { tasks: Task[] | null }) {
    const t = useTranslations('dashboard.agentsPage.work');
    const tStatus = useTranslations('dashboard.tasksPage.status');
    if (!tasks) return <AgentOverviewFailure message={t('recentFailed')} />;
    if (tasks.length === 0) {
        return (
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('recentEmpty')}</p>
        );
    }
    return (
        <ul className="divide-y divide-border/40 dark:divide-border-dark/40">
            {tasks.map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Link
                        dir="auto"
                        href={ROUTES.DASHBOARD_TASK(task.id)}
                        className="min-w-0 truncate font-medium text-text hover:text-primary hover:underline dark:text-text-dark"
                    >
                        {task.title}
                    </Link>
                    <span className="shrink-0 text-xs text-text-muted dark:text-text-muted-dark">
                        {tStatus(task.status)}
                    </span>
                </li>
            ))}
        </ul>
    );
}
