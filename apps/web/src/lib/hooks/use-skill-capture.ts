'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SkillCaptureStatus } from '@ever-works/contracts';
import { skillCaptureStatusAction } from '@/app/actions/skills';

const LOOK_INTERVAL_MS = 5_000;
/** Two minutes: a draft may take 90 seconds, and the job starts a little later. */
const LOOKS_MAX = 24;

export interface SkillCapture {
    status: SkillCaptureStatus | null;
    /** False once a draft takes so long that the page stopped asking. */
    isWatching: boolean;
    follow: (status: SkillCaptureStatus) => void;
    lookAgain: () => void;
}

/** Where the Skill of a run stands, read again every 5 seconds while it is being drafted. */
export function useSkillCapture(
    runId: string | null,
    initial: SkillCaptureStatus | null,
): SkillCapture {
    const [status, setStatus] = useState(initial);
    const [looksLeft, setLooksLeft] = useState(LOOKS_MAX);

    const isDrafting = status?.state === 'drafting';
    const isWatching = isDrafting && looksLeft > 0;

    useEffect(() => {
        if (!isWatching || !runId) return;
        let isGone = false;
        const look = async () => {
            const next = await skillCaptureStatusAction(runId).catch(() => null);
            if (isGone) return;
            if (next) setStatus(next);
            setLooksLeft((left) => left - 1);
        };
        const timer = setTimeout(() => void look(), LOOK_INTERVAL_MS);
        return () => {
            isGone = true;
            clearTimeout(timer);
        };
    }, [isWatching, looksLeft, runId]);

    const lookAgain = useCallback(() => setLooksLeft(LOOKS_MAX), []);
    const follow = useCallback((next: SkillCaptureStatus) => {
        setStatus(next);
        setLooksLeft(LOOKS_MAX);
    }, []);

    return { status, isWatching, follow, lookAgain };
}
