'use client';

import { useCallback, useMemo, useOptimistic, useState, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ListLoadFailed } from '@/components/common/ListLoadFailed';
import { Loader2 } from 'lucide-react';
import { listMoreAgentsAction } from '@/app/actions/agents';
import { HelpLink } from '@/components/help/HelpLink';
import { Button } from '@/components/ui/button';
import { usePathname, useRouter } from '@/i18n/navigation';
import type { Agent } from '@/lib/api/agents';
import {
    NO_AGENTS_LIST_FILTERS,
    agentsListFiltersKey,
    agentsListHref,
    hasAgentsListFilters,
    type AgentsListFilters,
} from '@/lib/agents-list-filters';
import { useAgentStatusPolling } from '@/lib/hooks/use-agent-status-polling';
import type { RecordListView } from '@/lib/record-visibility';
import { cn } from '@/lib/utils/cn';
import { AgentCard } from './AgentCard';
import { AgentsFilters } from './AgentsFilters';

const PANEL_CLASSES =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-6';

export interface AgentsCatalogProps {
    /** The first part of the list, read with `view` and `filters`. */
    agents: Agent[];
    /** How many Agents match in all. */
    total: number;
    view: RecordListView;
    filters: AgentsListFilters;
    /** The read failed, so nobody knows whether there are Agents. */
    failed: boolean;
    /** `agents` is all this list can show, so there is no "Load more". */
    hasOnlyFirstPart?: boolean;
    /** Said when the list of one Work is empty: the person may well have other Agents. */
    emptyFilterText?: string;
}

/** The Agent cards with their filters. The choices live in the address of the page. */
export function AgentsCatalog(props: AgentsCatalogProps) {
    const hasSomething = props.agents.length > 0 || hasAgentsListFilters(props.filters);
    if (hasSomething || props.failed) return <SearchableAgents {...props} />;
    const isNothingShared = props.view === 'shared' && !props.emptyFilterText;
    if (isNothingShared) return <NothingSharedNote />;
    return <NoAgentsYet title={props.emptyFilterText} />;
}

function SearchableAgents({
    agents,
    total,
    view,
    filters,
    failed,
    hasOnlyFirstPart = false,
}: AgentsCatalogProps) {
    const router = useRouter();
    const pathname = usePathname();
    const currentQuery = useSearchParams().toString();
    const [isReading, startReading] = useTransition();
    const [chosen, setChosen] = useOptimistic(filters);

    const choose = useCallback(
        (next: AgentsListFilters) => {
            startReading(() => {
                setChosen(next);
                const href = agentsListHref(pathname, new URLSearchParams(currentQuery), next);
                router.replace(href, { scroll: false });
            });
        },
        [currentQuery, pathname, router, setChosen],
    );

    const readAgain = () => startReading(() => router.refresh());
    const reset = () => choose(NO_AGENTS_LIST_FILTERS);
    const matchesNothing = !failed && agents.length === 0;
    const hasCards = !failed && agents.length > 0;

    return (
        <section aria-busy={isReading} data-testid="agents-catalog">
            <AgentsFilters filters={chosen} onChange={choose} />
            <div className={cn('transition-opacity', isReading && 'opacity-60')}>
                {failed && (
                    <ListLoadFailed list="agents" onRetry={readAgain} isRetrying={isReading} />
                )}
                {matchesNothing && <NoAgentMatches onReset={reset} />}
                {hasCards && (
                    <AgentCards
                        key={agentsListFiltersKey(filters)}
                        agents={agents}
                        total={total}
                        view={view}
                        filters={filters}
                        hasOnlyFirstPart={hasOnlyFirstPart}
                    />
                )}
            </div>
        </section>
    );
}

function NoAgentsYet({ title }: { title?: string }) {
    const t = useTranslations('dashboard.agentsPage.empty');
    return (
        <div className={PANEL_CLASSES}>
            <p className="text-sm text-text dark:text-text-dark">{title ?? t('title')}</p>
            <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1 max-w-2xl">
                {t('subtitle')}
            </p>
            <HelpLink target="agents#creating-an-agent" variant="emptyState" className="mt-3" />
        </div>
    );
}

function NothingSharedNote() {
    const t = useTranslations('dashboard.agentsPage');
    const tTabs = useTranslations('recordVisibility.tabs');
    return (
        <div className={PANEL_CLASSES}>
            <p className="text-sm text-text dark:text-text-dark">{t('emptyShared.title')}</p>
            <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1 max-w-2xl">
                {t('emptyShared.subtitle', { tab: tTabs('mine') })}
            </p>
        </div>
    );
}

function NoAgentMatches({ onReset }: { onReset: () => void }) {
    const t = useTranslations('dashboard.agentsPage.find');
    return (
        <div className={PANEL_CLASSES} role="status" data-testid="agents-no-match">
            <p className="text-sm text-text dark:text-text-dark">{t('noMatch')}</p>
            <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark">
                {t('noMatchHint')}
            </p>
            <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={onReset}
                data-testid="agents-reset-filters"
            >
                {t('reset')}
            </Button>
        </div>
    );
}

/** Agents of a later part of the list that the first part does not show already. */
function withoutRepeats(first: Agent[], later: Agent[]): Agent[] {
    const shown = new Set(first.map((agent) => agent.id));
    return later.filter((agent) => {
        const isNew = !shown.has(agent.id);
        shown.add(agent.id);
        return isNew;
    });
}

function AgentCards({
    agents,
    total,
    view,
    filters,
    hasOnlyFirstPart,
}: Omit<AgentsCatalogProps, 'failed' | 'emptyFilterText'>) {
    const t = useTranslations('dashboard.agentsPage.find');
    const [later, setLater] = useState<Agent[]>([]);
    const [reachedEnd, setReachedEnd] = useState(false);
    const [moreFailed, setMoreFailed] = useState(false);
    const [isLoadingMore, startLoadingMore] = useTransition();

    const shown = useMemo(() => [...agents, ...withoutRepeats(agents, later)], [agents, later]);
    const agentIds = useMemo(() => shown.map((agent) => agent.id), [shown]);
    const { statuses, isLoading: isLoadingStatuses } = useAgentStatusPolling(agentIds);
    const statusWhileMissing = isLoadingStatuses ? null : undefined;
    const canGrow = !hasOnlyFirstPart && !reachedEnd;
    const hasMore = canGrow && shown.length < total;

    const loadMore = () => {
        startLoadingMore(async () => {
            setMoreFailed(false);
            const offset = agents.length + later.length;
            const next = await listMoreAgentsAction(view, filters, offset).catch(() => null);
            if (next === null) {
                setMoreFailed(true);
                return;
            }
            setLater((before) => [...before, ...next.agents]);
            setReachedEnd(next.agents.length === 0);
        });
    };

    return (
        <>
            <div className="grid grid-cols-1 @lg/main:grid-cols-2 @3xl/main:grid-cols-3 gap-4">
                {shown.map((agent) => (
                    <AgentCard
                        key={agent.id}
                        agent={agent}
                        liveStatus={statuses.get(agent.id) ?? statusWhileMissing}
                    />
                ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted dark:text-text-muted-dark">
                <span role="status" data-testid="agents-showing">
                    {t('showing', { shown: shown.length, total: Math.max(total, shown.length) })}
                </span>
                {moreFailed && <span role="alert">{t('moreFailed')}</span>}
                {hasMore && (
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={loadMore}
                        disabled={isLoadingMore}
                        data-testid="agents-load-more"
                    >
                        {isLoadingMore && (
                            <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        )}
                        {t('loadMore')}
                    </Button>
                )}
            </div>
        </>
    );
}
