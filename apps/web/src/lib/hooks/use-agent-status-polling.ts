'use client';

import { useCallback, useEffect, useState } from 'react';
import { AGENT_STATUS_POLL_INTERVAL_MS, type AgentStatusDto } from '@ever-works/contracts';
import { getAgentStatusesAction } from '@/app/actions/agents';
import { useLatestRef } from './use-latest-ref';
import { useVisiblePoll } from './use-visible-poll';

export interface AgentStatusPolling {
    /** By Agent id. An Agent of somebody else is absent: its status is its owner's. */
    statuses: ReadonlyMap<string, AgentStatusDto>;
    /** The first answer for this list is still on its way. */
    isLoading: boolean;
}

const NO_STATUSES: ReadonlyMap<string, AgentStatusDto> = new Map();

/**
 * Keeps the status of every Agent of a list current with one read for all of
 * them, only while the tab is visible. A read that fails changes nothing: the
 * list keeps the last known statuses.
 */
export function useAgentStatusPolling(agentIds: readonly string[]): AgentStatusPolling {
    const idsKey = agentIds.join(',');
    const latestIdsKey = useLatestRef(idsKey);
    const [statuses, setStatuses] = useState(NO_STATUSES);
    const [answeredIdsKey, setAnsweredIdsKey] = useState('');

    const read = useCallback(async () => {
        if (idsKey === '') return;
        const next = await getAgentStatusesAction(idsKey.split(',')).catch(() => null);
        const isOfAnotherList = latestIdsKey.current !== idsKey;
        if (isOfAnotherList) return;
        setAnsweredIdsKey(idsKey);
        if (next === null) return;
        setStatuses(new Map(next.map((status) => [status.agentId, status])));
    }, [idsKey, latestIdsKey]);

    useEffect(() => {
        void read();
    }, [read]);
    useVisiblePoll(read, AGENT_STATUS_POLL_INTERVAL_MS, idsKey !== '');

    return { statuses, isLoading: answeredIdsKey !== idsKey };
}
