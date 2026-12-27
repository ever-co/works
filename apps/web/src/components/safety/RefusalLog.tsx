'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
    ACTION_CATEGORIES,
    isActionCategory,
    isSafetyRailId,
    SAFETY_RAIL_ORDER,
    type RailRefusalListDto,
} from '@ever-works/contracts';
import { listSafetyRefusalsAction } from '@/app/actions/settings/safety';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Link } from '@/i18n/navigation';
import {
    DEFAULT_REFUSAL_FILTERS,
    REFUSAL_PERIODS,
    type RefusalFilters,
} from '@/lib/api/safety.shared';
import { ROUTES } from '@/lib/constants';
import { RefusalGroupRow, RefusalRow } from './RefusalRow';
import { appendRefusals, messageKey, refusalLines } from './refusals.shared';
import { SafetyPanelError } from './SafetyPanelError';
import { useSafetyNames } from './use-safety-names';

/** The value of "all of them" in the filters: an option needs one, and no id is empty. */
const ALL = '';

const RAILS = [...SAFETY_RAIL_ORDER, 'taxonomy'] as const;

export interface AgentName {
    id: string;
    name: string;
}

/** What the rails stopped, newest first, with its filters. It loads and fails on its own. */
export function RefusalLog({
    loaded,
    agents,
}: {
    /** The first page, or null when it could not be read. */
    loaded: RailRefusalListDto | null;
    agents: AgentName[];
}) {
    const t = useTranslations('dashboard.settings.safety.refusals');
    const [filters, setFilters] = useState<RefusalFilters>(DEFAULT_REFUSAL_FILTERS);
    const [log, setLog] = useState<RailRefusalListDto | null>(loaded);
    const [isLoading, setIsLoading] = useState(false);
    const [hasFailed, setHasFailed] = useState(loaded === null);
    const latestRequest = useRef(0);

    const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]));
    const nameOf = (agentId: string | null): string | null => {
        if (agentId === null) return null;
        return agentNames.get(agentId) ?? null;
    };

    const read = async (wanted: RefusalFilters, cursor?: string) => {
        latestRequest.current += 1;
        const request = latestRequest.current;
        setIsLoading(true);
        setHasFailed(false);
        const result = await listSafetyRefusalsAction(wanted, cursor).catch(() => null);
        if (request !== latestRequest.current) return;
        setIsLoading(false);
        if (!result?.success) {
            setHasFailed(true);
            return;
        }
        const page = result.data;
        setLog((before) => {
            const isNextPage = cursor !== undefined && before !== null;
            return isNextPage ? appendRefusals(before, page) : page;
        });
    };

    const applyFilters = (change: Partial<RefusalFilters>) => {
        const wanted = { ...filters, ...change };
        setFilters(wanted);
        setLog(null);
        void read(wanted);
    };

    const readAgain = () => {
        void read(filters, log?.nextCursor ?? undefined);
    };

    const lines = log ? refusalLines(log) : [];
    const nextCursor = log?.nextCursor ?? null;
    const isEmpty = log !== null && lines.length === 0 && nextCursor === null;
    const isFirstLoad = isLoading && log === null;

    return (
        <section aria-labelledby="safety-refusals" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3
                    id="safety-refusals"
                    className="text-base font-semibold text-text dark:text-text-dark"
                >
                    {t('title')}
                </h3>
                {log && (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('count', { count: log.total })}
                    </p>
                )}
            </div>
            <RefusalFilterBar filters={filters} agents={agents} onChange={applyFilters} />
            {isFirstLoad && (
                <p
                    role="status"
                    className="px-4 py-6 text-center text-sm text-text-muted dark:text-text-muted-dark"
                >
                    {t('loading')}
                </p>
            )}
            {lines.length > 0 && (
                <ul className="divide-y divide-border rounded-lg border border-border dark:divide-border-dark dark:border-border-dark">
                    {lines.map((line) =>
                        line.kind === 'stop' ? (
                            <RefusalRow
                                key={line.id}
                                stop={line.stop}
                                agentName={nameOf(line.stop.agentId)}
                            />
                        ) : (
                            <RefusalGroupRow
                                key={line.id}
                                group={line.group}
                                agentName={nameOf(line.group.agentId)}
                            />
                        ),
                    )}
                </ul>
            )}
            {hasFailed && <SafetyPanelError message={t('loadError')} onRetry={readAgain} />}
            {isEmpty && (
                <NothingStopped
                    filters={filters}
                    onClear={() => applyFilters({ railId: null, category: null, agentId: null })}
                />
            )}
            {nextCursor && !hasFailed && (
                <Button
                    size="sm"
                    variant="secondary"
                    loading={isLoading}
                    onClick={() => void read(filters, nextCursor)}
                >
                    {t('older')}
                </Button>
            )}
        </section>
    );
}

function RefusalFilterBar({
    filters,
    agents,
    onChange,
}: {
    filters: RefusalFilters;
    agents: AgentName[];
    onChange: (change: Partial<RefusalFilters>) => void;
}) {
    const t = useTranslations('dashboard.settings.safety');
    const names = useSafetyNames();

    const choosePeriod = (value: string) => {
        const days = REFUSAL_PERIODS.find((period) => String(period) === value);
        if (days) onChange({ days });
    };

    return (
        <div className="grid grid-cols-1 gap-2 @lg/main:grid-cols-2 @5xl/main:grid-cols-4">
            <Select
                size="sm"
                aria-label={t('refusals.filterPeriod')}
                value={String(filters.days)}
                onValueChange={choosePeriod}
                data-testid="refusals-period"
            >
                {REFUSAL_PERIODS.map((days) => (
                    <option key={days} value={String(days)}>
                        {t('refusals.lastDays', { days })}
                    </option>
                ))}
            </Select>
            <Select
                size="sm"
                aria-label={t('refusals.filterRail')}
                value={filters.railId ?? ALL}
                onValueChange={(value) =>
                    onChange({ railId: isSafetyRailId(value) ? value : null })
                }
                data-testid="refusals-rail"
            >
                <option value={ALL}>{t('refusals.allRails')}</option>
                {RAILS.map((rail) => (
                    <option key={rail} value={rail}>
                        {t(`rail.${messageKey(rail)}`)}
                    </option>
                ))}
            </Select>
            <Select
                size="sm"
                aria-label={t('refusals.filterCategory')}
                value={filters.category ?? ALL}
                onValueChange={(value) =>
                    onChange({ category: isActionCategory(value) ? value : null })
                }
                data-testid="refusals-category"
            >
                <option value={ALL}>{t('refusals.allCategories')}</option>
                {ACTION_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                        {names.category(category)}
                    </option>
                ))}
            </Select>
            <Select
                size="sm"
                aria-label={t('refusals.filterAgent')}
                value={filters.agentId ?? ALL}
                onValueChange={(value) => onChange({ agentId: value || null })}
                data-testid="refusals-agent"
            >
                <option value={ALL}>{t('refusals.allAgents')}</option>
                {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                        {agent.name}
                    </option>
                ))}
            </Select>
        </div>
    );
}

function NothingStopped({ filters, onClear }: { filters: RefusalFilters; onClear: () => void }) {
    const t = useTranslations('dashboard.settings.safety.refusals');
    const isNarrowed = [filters.railId, filters.category, filters.agentId].some(Boolean);

    if (isNarrowed) {
        return (
            <div className="space-y-3 rounded-lg border border-border px-4 py-6 text-center dark:border-border-dark">
                <p className="text-sm text-text dark:text-text-dark">{t('noMatch')}</p>
                <Button size="sm" variant="secondary" onClick={onClear}>
                    {t('clearFilters')}
                </Button>
            </div>
        );
    }
    return (
        <div className="space-y-1 rounded-lg border border-border px-4 py-6 text-center dark:border-border-dark">
            <p className="text-sm text-text dark:text-text-dark">
                {t('empty', { days: filters.days })}
            </p>
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('emptyHint')}</p>
            <Link
                href={ROUTES.DASHBOARD_RUNS}
                className="text-sm underline underline-offset-2 text-text dark:text-text-dark"
            >
                {t('openRuns')}
            </Link>
        </div>
    );
}
