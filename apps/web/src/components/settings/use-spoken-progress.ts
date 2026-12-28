'use client';

import { useEffect, useRef, useState } from 'react';

const QUIET_FOR_MS = 30_000;

/**
 * The text of a live region that changes at most every 30 seconds, so a screen reader is not
 * interrupted by each percent. A new `subject` (the backup started, ended) is said at once.
 */
export function useSpokenProgress(text: string, subject: string): string {
    const [spoken, setSpoken] = useState('');
    const last = useRef({ at: 0, subject: '' });

    useEffect(() => {
        const isNewSubject = last.current.subject !== subject;
        const quietLeft = last.current.at + QUIET_FOR_MS - Date.now();
        const wait = isNewSubject ? 0 : Math.max(0, quietLeft);
        const timer = setTimeout(() => {
            last.current = { at: Date.now(), subject };
            setSpoken(text);
        }, wait);
        return () => clearTimeout(timer);
    }, [text, subject]);

    return spoken;
}
