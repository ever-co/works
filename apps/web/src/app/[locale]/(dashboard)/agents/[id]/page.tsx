import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Bot, CalendarClock, Clock, HeartPulse, Monitor, Moon, TriangleAlert } from 'lucide-react';
import { agentsAPI, type Agent } from '@/lib/api/agents';
import { isAgentIdleBehavior } from '@/lib/api/agents.shared';
import { AgentAttachmentsPanel } from '@/components/agents/AgentAttachmentsPanel';
import { AgentGuardrailsCard } from '@/components/agents/AgentGuardrailsCard';
import { AgentSessionsBlock } from '@/components/agents/AgentSessionsBlock';
import {
    AGENT_SCOPE_KEY,
    AGENT_STATUS_KEY,
    agentLastRunStatusKey,
    hasHeartbeatCadence,
} from '@/components/agents/agent-card.shared';
import { ShowDateTime } from '@/components/ui/show-datetime';
import { MessageAgentButton } from '@/components/ai/conversations/ConversationEntryButtons';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';
import { isFleetEnabled } from '@/lib/fleet-flags';
import { CollapsibleMarkdown } from '@/components/markdown/CollapsibleMarkdown';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 5. Dashboard tab is the
 * default landing surface for `/agents/[id]`. Surfaces an overview
 * hero (avatar + status), quick stat tiles (heartbeat, idle
 * behavior, last / next run), capabilities, and attachments.
 */

const STATUS_TONE: Record<Agent['status'], string> = {
    draft: 'bg-text-muted/10 text-text-muted',
    active: 'bg-success/10 text-success',
    paused: 'bg-warning/10 text-warning',
    running: 'bg-info/10 text-info',
    error: 'bg-danger/10 text-danger',
    archived: 'bg-text-muted/10 text-text-muted',
};

function initialsOf(name: string): string {
    return (
        name
            .split(/\s+/)
            .map((p) => p.charAt(0))
            .join('')
            .slice(0, 2)
            .toUpperCase() || 'A'
    );
}

function StatTile({
    icon: Icon,
    label,
    children,
    accent,
}: {
    icon: typeof Clock;
    label: string;
    children: React.ReactNode;
    accent?: string;
}) {
    return (
        <div className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-4">
            <div className="flex items-center gap-2 text-text-muted dark:text-text-muted-dark">
                <Icon className={`w-3.5 h-3.5 ${accent ?? ''}`} />
                <span className="text-[11px] uppercase tracking-wide">{label}</span>
            </div>
            <div className="mt-2 text-sm font-medium text-text dark:text-text-dark line-clamp-2 break-words">
                {children}
            </div>
        </div>
    );
}

export default async function AgentDashboardPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const agent = await agentsAPI.get(id);
    if (!agent) notFound();
    // Server-fetch the attachment edges so the client panel can hydrate
    // with the existing list. Defensive `.catch` so a missing migration
    // on a stale env doesn't 500 the whole page.
    const attachments = await agentsAPI.listAttachments(id).catch(() => []);

    const t = await getTranslations('dashboard.agentsPage.overview');
    const tCard = await getTranslations('dashboard.agentsPage.card');
    const runFailing = agent.errorCount > 0;
    let healthTitle = t('healthy');
    if (runFailing) {
        healthTitle = t('failing');
    }
    const healthFacts = [
        t('errorCount', { count: agent.errorCount }),
        t('pausesAfter', { count: agent.pauseAfterFailures }),
    ];
    if (agent.lastRunStatus) {
        const lastRunKey = agentLastRunStatusKey(agent.lastRunStatus);
        // A status this build does not know shows as stored.
        const status = lastRunKey ? tCard(lastRunKey) : agent.lastRunStatus;
        healthFacts.push(t('lastRunStatus', { status }));
    }
    let heartbeatLabel = t('manual');
    if (hasHeartbeatCadence(agent.heartbeatCadence)) {
        heartbeatLabel = agent.heartbeatCadence;
    }
    // Agent computers — the primary action row's "Watch computer", shown
    // with the fleet it watches. With no computer yet it still opens the
    // page, whose empty state is the way to add one.
    const showWatchComputer = isFleetEnabled();
    const tComputer = await getTranslations('dashboard.computer');
    const tIdleBehavior = await getTranslations('dashboard.agentsPage.settings.idleBehavior');
    // A stored value outside the enum (an imported envelope) shows as written.
    let idleBehaviorLabel: string = agent.idleBehavior;
    if (isAgentIdleBehavior(agent.idleBehavior)) {
        idleBehaviorLabel = tIdleBehavior(agent.idleBehavior);
    }

    return (
        <div className="p-6 space-y-4 max-w-screen-2xl mx-auto">
            {/* Overview hero */}
            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5">
                <div className="flex items-start gap-4">
                    <div className="shrink-0 w-14 h-14 rounded-xl bg-concept-agents/10 border border-concept-agents/20 flex items-center justify-center">
                        {agent.avatarMode === 'initials' ? (
                            <span className="text-base font-semibold text-concept-agents">
                                {initialsOf(agent.name)}
                            </span>
                        ) : (
                            <Bot className="w-6 h-6 text-concept-agents" />
                        )}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2
                                dir="auto"
                                className="text-lg font-semibold text-text dark:text-text-dark truncate"
                            >
                                {agent.name}
                            </h2>
                            <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${STATUS_TONE[agent.status]}`}
                            >
                                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                                {tCard(AGENT_STATUS_KEY[agent.status])}
                            </span>
                            {/* Opens a Conversation with this Agent in the docked panel, in place. */}
                            <MessageAgentButton
                                agent={{ id: agent.id, name: agent.name, status: agent.status }}
                                className="ms-auto"
                            />
                        </div>
                        <p
                            dir="auto"
                            className="mt-0.5 text-sm text-text-muted dark:text-text-muted-dark truncate"
                        >
                            {agent.title ?? t('noTitle')}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="rounded-md bg-surface-secondary dark:bg-surface-secondary-dark px-2 py-1 text-text-secondary dark:text-text-secondary-dark">
                                {t('scope', { scope: tCard(AGENT_SCOPE_KEY[agent.scope]) })}
                            </span>
                            <span className="rounded-md bg-surface-secondary dark:bg-surface-secondary-dark px-2 py-1 font-mono text-text-secondary dark:text-text-secondary-dark">
                                {agent.modelId ?? t('defaultModel')}
                            </span>
                            <span className="rounded-md bg-surface-secondary dark:bg-surface-secondary-dark px-2 py-1 font-mono text-text-muted dark:text-text-muted-dark">
                                {agent.slug}
                            </span>
                        </div>
                        {showWatchComputer ? (
                            <div
                                className="mt-4 flex flex-wrap items-center gap-2"
                                data-testid="agent-hero-actions"
                            >
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    href={ROUTES.DASHBOARD_AGENT_COMPUTER(agent.id)}
                                >
                                    <Monitor className="me-1.5 h-3.5 w-3.5" aria-hidden />
                                    {tComputer('heroAction')}
                                </Button>
                            </div>
                        ) : null}
                    </div>
                </div>
            </section>

            {/* Quick stats */}
            <div className="grid grid-cols-2 @lg/main:grid-cols-4 gap-3">
                <StatTile icon={HeartPulse} label={t('heartbeat')} accent="text-danger">
                    {heartbeatLabel}
                </StatTile>
                <StatTile icon={Moon} label={t('idleBehavior')}>
                    {idleBehaviorLabel}
                </StatTile>
                <StatTile icon={Clock} label={t('lastRun')}>
                    {agent.lastRunAt ? <ShowDateTime value={agent.lastRunAt} /> : '—'}
                </StatTile>
                <StatTile icon={CalendarClock} label={t('nextHeartbeat')}>
                    {agent.nextHeartbeatAt ? <ShowDateTime value={agent.nextHeartbeatAt} /> : '—'}
                </StatTile>
            </div>

            {/* Health strip */}
            <section
                className={`flex items-center gap-3 rounded-xl border p-4 ${
                    runFailing
                        ? 'border-danger/30 bg-danger/5'
                        : 'border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark'
                }`}
            >
                <div
                    className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center ${
                        runFailing
                            ? 'bg-danger/10 border border-danger/20'
                            : 'bg-success/10 border border-success/20'
                    }`}
                >
                    <TriangleAlert
                        className={`w-4 h-4 ${runFailing ? 'text-danger' : 'text-success'}`}
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-text dark:text-text-dark">
                        {healthTitle}
                    </div>
                    <div className="text-xs text-text-muted dark:text-text-muted-dark">
                        {healthFacts.join(' · ')}
                    </div>
                </div>
            </section>

            {/* Capabilities */}
            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5">
                <div className="mb-3">
                    <h2 className="text-sm font-medium text-text dark:text-text-dark">
                        {t('capabilities')}
                    </h2>
                </div>
                {agent.capabilities ? (
                    <CollapsibleMarkdown
                        content={agent.capabilities}
                        collapsedHeight={320}
                        data-testid="agent-capabilities"
                    />
                ) : (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark italic">
                        {t('capabilitiesEmpty')}
                    </p>
                )}
            </section>

            {/* Dispatch guardrails */}
            <AgentGuardrailsCard agentId={id} initial={agent.guardrails ?? null} />

            {/* Sessions on computers (FL-04 P2) — renders nothing unless FLEET_SESSIONS_ENABLED. */}
            <AgentSessionsBlock agentId={id} agentName={agent.name} />

            <AgentAttachmentsPanel agentId={id} initial={attachments} />
        </div>
    );
}
