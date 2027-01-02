'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readAgentContextLoadAction } from '@/app/actions/agent-file-versions';
import type { AgentContextLoad, AgentFileName } from '@/lib/api/agents';

const MEASURE_DELAY_MS = 400;

export type AgentFileTexts = Partial<Record<AgentFileName, string>>;

interface Measured {
    load: AgentContextLoad;
    /** The saved texts the numbers belong to. The person may have written more since. */
    texts: AgentFileTexts;
}

/**
 * How much of an Agent's files a run reads, asked again after each save. `savedVersion` changes
 * when a saved text does. The last numbers stay on the page until the new ones are there.
 */
export function useAgentContextLoad(
    agentId: string,
    savedTexts: AgentFileTexts,
    savedVersion: string,
) {
    const [measured, setMeasured] = useState<Measured | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const latestTexts = useRef(savedTexts);

    useEffect(() => {
        latestTexts.current = savedTexts;
    });

    useEffect(() => {
        let outdated = false;
        const measure = async () => {
            const texts = latestTexts.current;
            const answer = await readAgentContextLoadAction(agentId).catch(() => null);
            if (outdated) return;
            const hasFailed = !answer?.ok;
            setFailed(hasFailed);
            setMeasured(answer?.ok ? { load: answer.data, texts } : null);
        };
        const timer = setTimeout(() => void measure(), MEASURE_DELAY_MS);
        return () => {
            outdated = true;
            clearTimeout(timer);
        };
    }, [agentId, savedVersion, attempt]);

    const retry = useCallback(() => {
        setFailed(false);
        setAttempt((count) => count + 1);
    }, []);

    return { load: measured?.load ?? null, texts: measured?.texts ?? {}, failed, retry };
}
