'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getApprovalAction } from '@/app/actions/dashboard/agent-approvals';
import { heldActionState, isHeldActionProposal } from '@/components/approvals/held-action.shared';
import type { AgentActionProposal } from '@/lib/api/agent-approvals';

/** An approved action usually takes a second or two; after a minute the page asks less often. */
const REFRESH_EVERY_MS = 3_000;
const SLOW_REFRESH_EVERY_MS = 30_000;
const FAST_REFRESHES = 20;

function refreshDelay(refreshes: number): number {
    if (refreshes < FAST_REFRESHES) return REFRESH_EVERY_MS;
    return SLOW_REFRESH_EVERY_MS;
}

export interface HeldActionView {
    /** The stopped action behind a decision; null for every other decision. */
    proposal: AgentActionProposal | null;
    /** The decision names a proposal that could not be read. */
    isUnreadable: boolean;
    reload: () => void;
}

/** Reads what a decision will do, and follows it after the approval until it is done. */
export function useHeldAction(proposalId: string | null): HeldActionView {
    const [proposal, setProposal] = useState<AgentActionProposal | null>(null);
    const [isUnreadable, setIsUnreadable] = useState(false);
    const [reads, setReads] = useState(0);
    const [finishedReads, setFinishedReads] = useState(0);
    const refreshes = useRef(0);

    const reload = useCallback(() => {
        refreshes.current = 0;
        setReads((count) => count + 1);
    }, []);

    useEffect(() => {
        setProposal(null);
        setIsUnreadable(false);
        refreshes.current = 0;
    }, [proposalId]);

    useEffect(() => {
        if (!proposalId) return;
        let isCurrent = true;
        const read = async () => {
            const row = await getApprovalAction(proposalId).catch(() => null);
            if (!isCurrent) return;
            setIsUnreadable(row === null);
            if (row) setProposal(row);
            setFinishedReads((count) => count + 1);
        };
        void read();
        return () => {
            isCurrent = false;
        };
    }, [proposalId, reads]);

    const isHeld = proposal !== null && isHeldActionProposal(proposal);
    const isRunning = isHeld && heldActionState(proposal) === 'running';

    useEffect(() => {
        if (!isRunning) return;
        const timer = setTimeout(() => {
            refreshes.current += 1;
            setReads((count) => count + 1);
        }, refreshDelay(refreshes.current));
        return () => clearTimeout(timer);
    }, [isRunning, finishedReads]);

    return { proposal: isHeld ? proposal : null, isUnreadable, reload };
}
