'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AGENT_STATUS_POLL_INTERVAL_MS, type AgentIdentityDto } from '@ever-works/contracts';
import { getAgentIdentityAction } from '@/app/actions/agents';
import { useVisiblePoll } from './use-visible-poll';

export interface AgentIdentityPolling {
    identity: AgentIdentityDto;
    /** When the last read that worked came back; `null` while every read works. */
    staleSince: number | null;
    refresh: () => Promise<void>;
}

/**
 * Keeps what the Agent card says true while the page stays open. A read that
 * fails changes nothing on the card: it keeps the last known state and says
 * since when.
 */
export function useAgentIdentityPolling(initial: AgentIdentityDto): AgentIdentityPolling {
    const [seed, setSeed] = useState(initial);
    const [identity, setIdentity] = useState(initial);
    const [staleSince, setStaleSince] = useState<number | null>(null);
    const lastReadAt = useRef(0);
    const isReading = useRef(false);
    const isGone = useRef(false);

    // The page read the Agent again (a pause, a resume, a navigation back).
    if (seed !== initial) {
        setSeed(initial);
        setIdentity(initial);
        setStaleSince(null);
    }

    useEffect(() => {
        lastReadAt.current = Date.now();
    }, [initial]);

    useEffect(() => {
        isGone.current = false;
        return () => {
            isGone.current = true;
        };
    }, []);

    const agentId = initial.agent.id;
    const refresh = useCallback(async () => {
        if (isReading.current) return;
        isReading.current = true;
        try {
            const next = await getAgentIdentityAction(agentId).catch(() => null);
            if (isGone.current) return;
            if (next === null) {
                setStaleSince(lastReadAt.current);
                return;
            }
            lastReadAt.current = Date.now();
            setIdentity(next);
            setStaleSince(null);
        } finally {
            isReading.current = false;
        }
    }, [agentId]);

    useVisiblePoll(refresh, AGENT_STATUS_POLL_INTERVAL_MS);

    return { identity, staleSince, refresh };
}
