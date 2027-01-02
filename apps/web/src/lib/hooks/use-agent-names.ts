'use client';

import { useEffect, useMemo, useState } from 'react';
import type { AgentPickerOption } from '@/lib/api/agents.shared';
import { listAgentOptionsAction } from '@/app/actions/agents';

/**
 * The names of the person's own Agents by id, read once `enabled` is true. Empty until then,
 * and when the read fails: the caller shows the short id instead.
 */
export function useAgentNames(enabled: boolean): Map<string, string> {
    const [agents, setAgents] = useState<AgentPickerOption[]>([]);

    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        void (async () => {
            try {
                const options = await listAgentOptionsAction();
                if (!cancelled) setAgents(options);
            } catch {
                // Best-effort: without names the caller falls back to the id.
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [enabled]);

    return useMemo(() => new Map(agents.map((agent) => [agent.id, agent.name])), [agents]);
}
