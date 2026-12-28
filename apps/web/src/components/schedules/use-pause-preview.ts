'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { previewPauseAllSchedules } from '@/app/actions/dashboard/schedules';
import type { SchedulePausePreview } from '@/lib/api/schedules';
import { breakerScopeOf } from './pause-everything.shared';

/** What a pause would do, counted again whenever the scope changes. */
export function usePausePreview(agentId: string | null) {
    const [preview, setPreview] = useState<SchedulePausePreview | null>(null);
    const [hasFailed, setHasFailed] = useState(false);
    /** Only the newest count may be shown: the one of another agent would be wrong. */
    const newestRead = useRef(0);

    const count = useCallback(async () => {
        const request = ++newestRead.current;
        setPreview(null);
        setHasFailed(false);
        const response = await previewPauseAllSchedules(breakerScopeOf(agentId)).catch(() => ({
            ok: false as const,
        }));
        if (request !== newestRead.current) return;
        if (response.ok) setPreview(response.preview);
        else setHasFailed(true);
    }, [agentId]);

    useEffect(() => {
        void count();
    }, [count]);

    return { preview, hasFailed, countAgain: count };
}
