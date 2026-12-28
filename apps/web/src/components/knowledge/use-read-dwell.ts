'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { KB_LIBRARY_READ_DWELL_MS } from '@ever-works/contracts';
import { useLatestRef } from '@/lib/hooks/use-latest-ref';

/** The document version on screen. */
export interface ReadDwellVersion {
    documentId: string;
    revision: number;
    /** The person has read this version already. */
    isRead: boolean;
}

interface SettledVersion {
    documentId: string;
    revision: number;
}

/**
 * Call `onRead` once the person has had this version of the document on
 * screen for two seconds, at most once per version. Time in a background tab
 * does not count, and leaving the page cancels it.
 *
 * A newer version that appears while the document stays open is the person's
 * own save (or a reload they asked for), so it counts as read at once.
 *
 * Returns `settle`: call it when the person marks the document themselves, so
 * a mark they just took back is not put on again.
 */
export function useReadDwell(
    element: RefObject<HTMLElement | null>,
    version: ReadDwellVersion | null,
    onRead: () => void,
): () => void {
    const settled = useRef<SettledVersion | null>(null);
    const onReadRef = useLatestRef(onRead);
    const versionRef = useLatestRef(version);
    const documentId = version?.documentId ?? null;
    const revision = version?.revision ?? 0;
    const isRead = version?.isRead ?? false;

    const settle = useCallback(() => {
        const current = versionRef.current;
        if (!current) return;
        settled.current = { documentId: current.documentId, revision: current.revision };
    }, [versionRef]);

    useEffect(() => {
        if (!documentId) return;
        const last = settled.current;
        const wasOpenHere = last?.documentId === documentId;
        if (wasOpenHere && last.revision >= revision) return;

        const finish = () => {
            settled.current = { documentId, revision };
            onReadRef.current();
        };
        if (isRead) {
            settled.current = { documentId, revision };
            return;
        }
        if (wasOpenHere) {
            finish();
            return;
        }
        return watchForDwell(element.current, finish);
    }, [documentId, revision, isRead, element, onReadRef]);

    return settle;
}

/** Run `onDone` once after an unbroken dwell; the result cancels it. */
function watchForDwell(element: HTMLElement | null, onDone: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isOnScreen = !element || typeof IntersectionObserver === 'undefined';
    let observer: IntersectionObserver | null = null;

    const stop = () => {
        clearTimeout(timer);
        observer?.disconnect();
        document.removeEventListener('visibilitychange', restart);
    };
    const restart = () => {
        clearTimeout(timer);
        const isReading = isOnScreen && document.visibilityState === 'visible';
        if (!isReading) return;
        timer = setTimeout(() => {
            stop();
            onDone();
        }, KB_LIBRARY_READ_DWELL_MS);
    };

    if (element && !isOnScreen) {
        // Seen once is enough: scrolling down the document is reading it.
        observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            isOnScreen = true;
            observer?.disconnect();
            restart();
        });
        observer.observe(element);
    }
    document.addEventListener('visibilitychange', restart);
    restart();
    return stop;
}
