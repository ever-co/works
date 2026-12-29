'use client';

import { useEffect, useState } from 'react';
import { useLatestRef } from '@/lib/hooks/use-latest-ref';

/** What an editor keeps in the tab until it is saved: the fields, and the text they were based on. */
export interface KeptText<Fields> {
    fields: Fields;
    baseContentHash?: string;
}

/** Every kept text is found by this beginning when the person signs out. */
const KEY_PREFIX = 'kept-text:';

export function readKeptText<Fields>(key: string): KeptText<Fields> | null {
    try {
        const stored = window.sessionStorage.getItem(KEY_PREFIX + key);
        return stored ? (JSON.parse(stored) as KeptText<Fields>) : null;
    } catch {
        return null;
    }
}

export function writeKeptText<Fields>(key: string, value: KeptText<Fields> | null): void {
    try {
        if (value) window.sessionStorage.setItem(KEY_PREFIX + key, JSON.stringify(value));
        else window.sessionStorage.removeItem(KEY_PREFIX + key);
    } catch {
        // Storage is blocked or full: the warning before the tab closes is what is left.
    }
}

/** After a sign-out: the next person in this tab does not get the texts of the one before. */
export function forgetKeptTexts(): void {
    try {
        const keys = Object.keys(window.sessionStorage);
        const keptKeys = keys.filter((key) => key.startsWith(KEY_PREFIX));
        keptKeys.forEach((key) => window.sessionStorage.removeItem(key));
    } catch {
        // Storage is blocked: nothing was kept.
    }
}

/**
 * Keeps an unsaved text while the person is on another page of the app, and
 * asks before the tab closes with one. `onFound` gets what an earlier visit
 * left. `unsaved` is `null` when there is nothing to keep.
 */
export function useKeptText<Fields>(
    key: string,
    unsaved: KeptText<Fields> | null,
    onFound: (kept: KeptText<Fields>) => void,
): void {
    const [ready, setReady] = useState(false);
    const onFoundRef = useLatestRef(onFound);

    useEffect(() => {
        const kept = readKeptText<Fields>(key);
        if (kept) onFoundRef.current(kept);
        setReady(true);
    }, [key, onFoundRef]);

    useEffect(() => {
        // Not before the earlier text was read: a page that opens has nothing
        // unsaved yet, and writing that would remove it.
        if (ready) writeKeptText(key, unsaved);
    }, [key, ready, unsaved]);

    useEffect(() => {
        if (!unsaved) return;
        const askBeforeClosing = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', askBeforeClosing);
        return () => window.removeEventListener('beforeunload', askBeforeClosing);
    }, [unsaved]);
}
