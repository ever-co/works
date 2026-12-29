'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { findAgentOptionAction, listAgentOptionsAction } from '@/app/actions/agents';
import { Select } from '@/components/ui/select';
import {
    ServerSearchSelect,
    type ServerSearchOption,
    type ServerSearchPage,
} from '@/components/ui/server-search-select';
import type { AgentName } from './refusals.shared';

/** The value of "all of them": an option needs one, and no id is empty. */
const ALL = '';

/** How many matches a search shows. One more is asked for, to tell whether there are others. */
const MOST_FOUND = 100;

const NO_ICONS = {};

function toOption({ id, name }: AgentName): ServerSearchOption {
    return { value: id, label: name };
}

async function searchAgents(text: string): Promise<ServerSearchPage> {
    const found = await listAgentOptionsAction(MOST_FOUND + 1, text);
    const shown = found.slice(0, MOST_FOUND);
    return { options: shown.map(toOption), hasMore: found.length > MOST_FOUND };
}

async function findAgent(id: string): Promise<ServerSearchOption | null> {
    const agent = await findAgentOptionAction(id);
    if (!agent) return null;
    return toOption(agent);
}

/** Whose stops to show. With more Agents than the page loaded, a search field asks the server. */
export function RefusalAgentFilter({
    agents,
    hasMore,
    value,
    onChange,
}: {
    agents: AgentName[];
    hasMore: boolean;
    value: string | null;
    onChange: (agentId: string | null) => void;
}) {
    const t = useTranslations('dashboard.settings.safety.refusals');
    const fieldId = useId();
    const choose = (chosen: string) => onChange(chosen || null);

    if (hasMore) {
        return (
            <div>
                <label htmlFor={fieldId} className="sr-only">
                    {t('filterAgent')}
                </label>
                <ServerSearchSelect
                    id={fieldId}
                    size="sm"
                    value={value ?? ALL}
                    onValueChange={choose}
                    firstPage={{ options: agents.map(toOption), hasMore }}
                    search={searchAgents}
                    findChosen={findAgent}
                    noneOption={{ value: ALL, label: t('allAgents') }}
                    iconMap={NO_ICONS}
                    testId="refusals-agent"
                />
            </div>
        );
    }
    return (
        <Select
            size="sm"
            aria-label={t('filterAgent')}
            value={value ?? ALL}
            onValueChange={choose}
            data-testid="refusals-agent"
        >
            <option value={ALL}>{t('allAgents')}</option>
            {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                    {agent.name}
                </option>
            ))}
        </Select>
    );
}
