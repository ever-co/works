import { useTranslations } from 'next-intl';
import type { AgentStatus } from '@/lib/api/agents.shared';
import { AGENT_STATUS_KEYS } from './agent-status-keys';

const STATUS_TONE: Record<AgentStatus, string> = {
    draft: 'bg-text-muted/10 text-text-muted',
    active: 'bg-success/10 text-success',
    paused: 'bg-warning/10 text-warning',
    running: 'bg-info/10 text-info',
    error: 'bg-danger/10 text-danger',
    archived: 'bg-text-muted/10 text-text-muted',
};

/** The Agent's lifecycle status as a badge, beside its name. */
export function AgentLifecycleBadge({ status }: { status: AgentStatus }) {
    const t = useTranslations('dashboard.agentsPage.card');
    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${STATUS_TONE[status]}`}
        >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {t(AGENT_STATUS_KEYS[status])}
        </span>
    );
}
