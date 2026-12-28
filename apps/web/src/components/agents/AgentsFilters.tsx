'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { Select } from '@/components/ui/select';
import type { AgentScope } from '@/lib/api/agents';
import {
    AGENTS_SEARCH_MAX,
    AGENT_SCOPE_FILTERS,
    AGENT_STATUS_FILTERS,
    type AgentStatusFilter,
    type AgentsListFilters,
} from '@/lib/agents-list-filters';
import { cn } from '@/lib/utils/cn';

const SEARCH_DEBOUNCE_MS = 350;
const ANY_SCOPE = 'all';

/** The words the Agent cards already use. */
const STATUS_LABEL_KEY = {
    active: 'card.statusActive',
    paused: 'card.statusPaused',
    error: 'card.statusError',
} as const satisfies Record<AgentStatusFilter, string>;

const SCOPE_LABEL_KEY = {
    tenant: 'card.scopeTenant',
    mission: 'card.scopeMission',
    idea: 'card.scopeIdea',
    work: 'card.scopeWork',
} as const satisfies Record<AgentScope, string>;

const STATUS_CHOICES: ReadonlyArray<AgentStatusFilter | null> = [null, ...AGENT_STATUS_FILTERS];

const CHIP_BASE =
    'inline-flex h-8 items-center rounded-full border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 dark:focus-visible:ring-white/20';
const CHIP_ON = 'bg-primary/10 border-primary/40 text-primary dark:text-white';
const CHIP_OFF =
    'bg-card dark:bg-card-primary-dark border-card-border dark:border-white/9 text-text dark:text-text-secondary-dark/80 hover:border-border-secondary dark:hover:border-white/20';

export interface AgentsFiltersProps {
    filters: AgentsListFilters;
    onChange: (next: AgentsListFilters) => void;
}

/** Status chips, scope and search of the Agents tab (spec FR-32, FR-33). */
export function AgentsFilters({ filters, onChange }: AgentsFiltersProps) {
    const t = useTranslations('dashboard.agentsPage');
    const [draft, setDraft] = useState(filters.search);
    const [knownSearch, setKnownSearch] = useState(filters.search);
    const [sentSearch, setSentSearch] = useState(filters.search);

    // The search can change from elsewhere too: Reset, or Back in the browser. The answer to
    // our own search is left out, so that it does not take back what was typed meanwhile.
    if (knownSearch !== filters.search) {
        setKnownSearch(filters.search);
        if (filters.search !== sentSearch) {
            setSentSearch(filters.search);
            setDraft(filters.search);
        }
    }

    const typedSearch = draft.trim();

    const apply = (change: Partial<AgentsListFilters>) => {
        setSentSearch(typedSearch);
        onChange({ ...filters, search: typedSearch, ...change });
    };

    useEffect(() => {
        if (typedSearch === sentSearch) return;
        const timer = setTimeout(() => {
            setSentSearch(typedSearch);
            onChange({ ...filters, search: typedSearch });
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [typedSearch, sentSearch, filters, onChange]);

    const changeScope = (value: string) => {
        const scope = AGENT_SCOPE_FILTERS.find((entry) => entry === value) ?? null;
        apply({ scope });
    };

    return (
        <div
            role="search"
            aria-label={t('find.label')}
            className="mb-4 flex flex-wrap items-center gap-2"
            data-testid="agents-filters"
        >
            <div
                role="group"
                aria-label={t('find.status')}
                className="flex flex-wrap items-center gap-1.5"
            >
                {STATUS_CHOICES.map((status) => {
                    const isOn = filters.status === status;
                    const label = status ? t(STATUS_LABEL_KEY[status]) : t('find.allStatuses');
                    return (
                        <button
                            key={status ?? 'all'}
                            type="button"
                            aria-pressed={isOn}
                            onClick={() => apply({ status })}
                            className={cn(CHIP_BASE, isOn ? CHIP_ON : CHIP_OFF)}
                            data-testid={`agents-status-${status ?? 'all'}`}
                        >
                            {label}
                        </button>
                    );
                })}
            </div>

            <Select
                value={filters.scope ?? ANY_SCOPE}
                onValueChange={changeScope}
                size="sm"
                className="w-full @lg/main:w-44"
                aria-label={t('find.scope')}
                data-testid="agents-scope-filter"
            >
                <option value={ANY_SCOPE}>{t('find.allScopes')}</option>
                {AGENT_SCOPE_FILTERS.map((scope) => (
                    <option key={scope} value={scope}>
                        {t(SCOPE_LABEL_KEY[scope])}
                    </option>
                ))}
            </Select>

            <div className="relative w-full @lg/main:ms-auto @lg/main:w-64">
                <Search
                    className="absolute start-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                    aria-hidden="true"
                />
                <input
                    type="search"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={t('find.searchPlaceholder')}
                    aria-label={t('find.search')}
                    maxLength={AGENTS_SEARCH_MAX}
                    className="h-8 w-full rounded-lg border border-card-border bg-card ps-7 pe-2 text-xs text-text placeholder-text-muted outline-none focus:border-primary dark:border-white/9 dark:bg-card-primary-dark dark:text-text-dark"
                    data-testid="agents-search"
                />
            </div>
        </div>
    );
}
