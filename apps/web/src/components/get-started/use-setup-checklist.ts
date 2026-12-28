'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ChecklistResponse } from '@ever-works/contracts/api';
import type { ActionResult } from '@/app/actions/plugins';
import { getChecklist } from '@/app/actions/onboarding/checklist';
import {
    createFeedPollTransport,
    useFeedUpdates,
    type FeedUpdateTransport,
} from '@/lib/hooks/use-feed-updates';

/** The API works the checklist out again at most this often (AW-20 FR-39). */
export const CHECKLIST_REFRESH_MS = 60_000;

const onceAMinute: FeedUpdateTransport = (notify) =>
    createFeedPollTransport(CHECKLIST_REFRESH_MS)(notify);

type LoadState = 'loading' | 'ready' | 'failed';

/** `undefined`: the page did not get an answer, so the card asks itself. */
export type InitialChecklist = ChecklistResponse | undefined;

export function isChecklistComplete(checklist: ChecklistResponse): boolean {
    return checklist.applicableCount > 0 && checklist.doneCount === checklist.applicableCount;
}

function isPutAway(checklist: ChecklistResponse): boolean {
    return checklist.hidden || checklist.dismissed;
}

/** The state behind the "Get set up" card: what it shows, and what its controls do. */
export function useSetupChecklist(initial: InitialChecklist) {
    const t = useTranslations('dashboard.getSetUp');
    const [checklist, setChecklist] = useState<ChecklistResponse | null>(initial ?? null);
    const [loadState, setLoadState] = useState<LoadState>(
        initial === undefined ? 'loading' : 'ready',
    );
    const [isSaving, setIsSaving] = useState(false);
    const changesSoFar = useRef(0);

    // The page was rendered again, for example after Help brought the card back.
    const [lastInitial, setLastInitial] = useState(initial);
    const isOnScreen = checklist !== null && !isPutAway(checklist);
    if (initial !== lastInitial) {
        setLastInitial(initial);
        if (initial) {
            setChecklist(initial);
            setLoadState('ready');
        } else if (!isOnScreen) {
            setLoadState('loading');
        }
    }

    const load = useCallback(async () => {
        const changesBefore = changesSoFar.current;
        const result = await getChecklist().catch(() => null);
        // Asked before the last change, so it would undo that change on screen.
        if (changesSoFar.current !== changesBefore) return;
        if (!result?.success || !result.data) {
            // What is on screen stays: only a card with nothing to show has failed.
            setLoadState((state) => (state === 'loading' ? 'failed' : state));
            return;
        }
        setChecklist(result.data);
        setLoadState('ready');
    }, []);

    useEffect(() => {
        if (loadState === 'loading') void load();
    }, [loadState, load]);

    const isOpen = isOnScreen && !isChecklistComplete(checklist);
    useFeedUpdates(() => void load(), { enabled: isOpen, transport: onceAMinute });

    /** Runs one change and shows its answer. True when it was saved. */
    const change = async (
        action: () => Promise<ActionResult<ChecklistResponse>>,
    ): Promise<boolean> => {
        if (isSaving) return false;
        setIsSaving(true);
        const result = await action().catch(() => null);
        setIsSaving(false);
        if (!result?.success || !result.data) {
            toast.error(t('actionFailed'));
            return false;
        }
        changesSoFar.current += 1;
        setChecklist(result.data);
        return true;
    };

    return {
        checklist: isOnScreen ? checklist : null,
        loadState,
        isSaving,
        change,
        refresh: load,
        retry: () => setLoadState('loading'),
    };
}
