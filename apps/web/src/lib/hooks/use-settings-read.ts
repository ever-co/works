'use client';

import { useEffect, useState } from 'react';
import { useLatestRef } from './use-latest-ref';

/** The read broke on the way, so there is not even an answer of the server. */
const NOT_READ = { ok: false } as const;

/**
 * Reads something once when the component appears, and again on `readAgain`.
 * `answer` is `null` while it reads. An answer that comes after a newer read
 * began, or after the component is gone, is dropped.
 */
export function useSettingsRead<Answer extends { ok: boolean }>(read: () => Promise<Answer>) {
    const [answer, setAnswer] = useState<Answer | typeof NOT_READ | null>(null);
    const [attempt, setAttempt] = useState(0);
    const latestRead = useLatestRef(read);

    useEffect(() => {
        let isCurrent = true;
        const readOnce = async () => {
            const next = await latestRead.current().catch(() => NOT_READ);
            if (isCurrent) setAnswer(next);
        };
        void readOnce();
        return () => {
            isCurrent = false;
        };
    }, [attempt, latestRead]);

    const readAgain = () => {
        setAnswer(null);
        setAttempt((count) => count + 1);
    };

    return { answer, readAgain };
}
