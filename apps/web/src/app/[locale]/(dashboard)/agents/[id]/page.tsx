import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import {
    Bot,
    CalendarClock,
    CheckCircle2,
    Clock,
    HeartPulse,
    Monitor,
    Moon,
    TriangleAlert,
} from 'lucide-react';
import { agentsAPI } from '@/lib/api/agents';
import { isAgentIdleBehavior } from '@/lib/api/agents.shared';
import { AgentAttachmentsPanel } from '@/components/agents/AgentAttachmentsPanel';
import { AgentGuardrailsCard } from '@/components/agents/AgentGuardrailsCard';
import { AgentIdentityCard } from '@/components/agents/AgentIdentityCard';
import { AgentLifecycleBadge } from '@/components/agents/AgentLifecycleBadge';
import { AgentOverviewLoading } from '@/components/agents/AgentOverviewCard';
import { AgentRecentTasks } from '@/components/agents/AgentRecentTasks';
import { AgentRunActivity } from '@/components/agents/AgentRunActivity';
import { AgentSessionsBlock } from '@/components/agents/AgentSessionsBlock';
import {
    AGENT_SCOPE_KEY,
    agentLastRunStatusKey,
    hasHeartbeatCadence,
} from '@/components/agents/agent-card.shared';
import { AssignTaskButton } from '@/components/agents/AssignTaskButton';
import { ShowDateTime } from '@/components/ui/show-datetime';
import { MessageAgentButton } from '@/components/ai/conversations/ConversationEntryButtons';
import { Button } from '@/components/ui/button';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { isFleetEnabled } from '@/lib/fleet-flags';
import { CollapsibleMarkdown } from '@/components/markdown/CollapsibleMarkdown';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 5. Dashboard tab is the
 * default landing surface for `/agents/[id]`. Surfaces an overview
 * hero (avatar + status), quick stat tiles (heartbeat, idle
 * behavior, last / next run), capabilities, and attachments.
 *
 * The hero is the identity card: what the Agent is doing and, when it
 * is stopped, why. Where that read fails (a shared Agent is readable,
 * its card is the owner's) the plain hero stands in for it.
 */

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
    const [attachments, identity, viewer] = await Promise.all([
        agentsAPI.listAttachments(id).catch(() => []),
        agentsAPI.getIdentity(id).catch(() => null),
        getAuthFromCookie(),
    ]);
    // An Agent shared with the viewer is readable, but its runs and Tasks are its owner's.
    const isOwner = viewer?.id === agent.userId;
    const canAssignTask = isOwner && agent.status !== 'archived';
    // Whatever would only be refused is left out. An older API does not say it, and shows it all.
    const isReadOnly = agent.viewerCanManage === false;

    const t = await getTranslations('dashboard.agentsPage.overview');
    const tCard = await getTranslations('dashboard.agentsPage.card');
    const runFailing = agent.errorCount > 0;
    let healthTitle = t('healthy');
    let HealthIcon = CheckCircle2;
    if (runFailing) {
        healthTitle = t('failing');
        HealthIcon = TriangleAlert;
    }
    // The run its card in the list shows. The heartbeat's own stands in where that was not read.
    const lastRunAt = agent.latestRun?.finishedAt ?? agent.lastRunAt;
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
    const showWatchComputer = isFleetEnabled() && !isReadOnly;
    const tComputer = await getTranslations('dashboard.computer');
    const tIdleBehavior = await getTranslations('dashboard.agentsPage.settings.idleBehavior');
    // A stored value outside the enum (an imported envelope) shows as written.
    let idleBehaviorLabel: string = agent.idleBehavior;
    if (isAgentIdleBehavior(agent.idleBehavior)) {
        idleBehaviorLabel = tIdleBehavior(agent.idleBehavior);
    }

    const avatar = (
        <div className="shrink-0 w-14 h-14 rounded-xl bg-concept-agents/10 border border-concept-agents/20 flex items-center justify-center">
            {agent.avatarMode === 'initials' ? (
                <span className="text-base font-semibold text-concept-agents">
                    {initialsOf(agent.name)}
                </span>
            ) : (
                <Bot className="w-6 h-6 text-concept-agents" />
            )}
        </div>
    );
    const facts = (
        <>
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
                        variant="ghost"
                        className="border border-border dark:border-border-dark"
                        href={ROUTES.DASHBOARD_AGENT_COMPUTER(agent.id)}
                    >
                        <Monitor className="me-1.5 h-3.5 w-3.5" aria-hidden />
                        {tComputer('heroAction')}
                    </Button>
                </div>
            ) : null}
        </>
    );
    const messageTarget = { id: agent.id, name: agent.name, status: agent.status };
    const assignableAgent = {
        id: agent.id,
        name: agent.name,
        isPaused: agent.status === 'paused',
    };
    const heroActions = (
        <>
            {canAssignTask ? <AssignTaskButton agent={assignableAgent} /> : null}
            {isReadOnly ? null : (
                <MessageAgentButton agent={messageTarget} className="min-h-8 px-3" />
            )}
        </>
    );

    return (
        <div className="p-6 space-y-4 max-w-screen-2xl mx-auto">
            {/* Overview hero */}
            {identity ? (
                <AgentIdentityCard initial={identity} avatar={avatar} actions={heroActions}>
                    {facts}
                </AgentIdentityCard>
            ) : (
                <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5">
                    <div className="flex items-start gap-4">
                        {avatar}
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                                <div className="min-w-0 flex-1 basis-60">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h2
                                            dir="auto"
                                            className="text-lg font-semibold text-text dark:text-text-dark truncate"
                                        >
                                            {agent.name}
                                        </h2>
                                        <AgentLifecycleBadge status={agent.status} />
                                    </div>
                                    <p
                                        dir="auto"
                                        className="mt-0.5 text-sm break-words text-text-muted dark:text-text-muted-dark sm:truncate"
                                    >
                                        {agent.title ?? t('noTitle')}
                                    </p>
                                </div>
                                {/* Opens a Conversation with this Agent in the docked panel, in place. */}
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                    {heroActions}
                                </div>
                            </div>
                            {facts}
                        </div>
                    </div>
                </section>
            )}

            {/* Quick stats */}
            <div className="grid grid-cols-2 @lg/main:grid-cols-4 gap-3">
                <StatTile icon={HeartPulse} label={t('heartbeat')} accent="text-danger">
                    {heartbeatLabel}
                </StatTile>
                <StatTile icon={Moon} label={t('idleBehavior')}>
                    {idleBehaviorLabel}
                </StatTile>
                <StatTile icon={Clock} label={t('lastRun')}>
                    {lastRunAt ? <ShowDateTime value={lastRunAt} /> : '—'}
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
                    <HealthIcon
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

            {isOwner ? (
                <div className="grid gap-4 @4xl/main:grid-cols-2">
                    <Suspense fallback={<AgentOverviewLoading />}>
                        <AgentRecentTasks agentId={id} />
                    </Suspense>
                    <Suspense fallback={<AgentOverviewLoading />}>
                        <AgentRunActivity agentId={id} />
                    </Suspense>
                </div>
            ) : null}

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

            {isReadOnly ? null : (
                <>
                    {/* Dispatch guardrails */}
                    <AgentGuardrailsCard agentId={id} initial={agent.guardrails ?? null} />

                    {/* Sessions on computers (FL-04 P2) — renders nothing unless FLEET_SESSIONS_ENABLED. */}
                    <AgentSessionsBlock agentId={id} agentName={agent.name} />

                    <AgentAttachmentsPanel agentId={id} initial={attachments} />
                </>
            )}
        </div>
    );
}
