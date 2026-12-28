'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** The link a plain click follows in this tab, or null when it opens elsewhere. */
function followedLink(event: MouseEvent): HTMLAnchorElement | null {
    const isPlainClick = event.button === 0 && !event.defaultPrevented;
    const isModified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    const target = event.target;
    if (!isPlainClick || isModified || !(target instanceof Element)) {
        return null;
    }
    const link = target.closest<HTMLAnchorElement>('a[href]');
    const opensElsewhere = !link || link.target === '_blank' || link.hasAttribute('download');
    if (opensElsewhere) {
        return null;
    }
    const isSamePage =
        link.origin === window.location.origin && link.pathname === window.location.pathname;
    if (isSamePage) {
        return null;
    }
    return link;
}

/**
 * Asks before the page is left while `isGuarded`: the browser asks on a reload or a closed tab,
 * and a click on a link of the app waits for {@link leave} or {@link stay}.
 */
export function useLeaveGuard(isGuarded: boolean) {
    const [waitingLink, setWaitingLink] = useState<HTMLAnchorElement | null>(null);
    const isLeaving = useRef(false);

    useEffect(() => {
        if (!isGuarded) {
            return undefined;
        }
        isLeaving.current = false;
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            if (!isLeaving.current) {
                event.preventDefault();
            }
        };
        const onClick = (event: MouseEvent) => {
            const link = followedLink(event);
            if (!link || isLeaving.current) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            setWaitingLink(link);
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        // In the capture phase: the app's own links navigate from a click handler further down.
        window.addEventListener('click', onClick, true);
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            window.removeEventListener('click', onClick, true);
        };
    }, [isGuarded]);

    const stay = useCallback(() => setWaitingLink(null), []);
    const leave = useCallback(() => {
        const link = waitingLink;
        setWaitingLink(null);
        if (!link) {
            return;
        }
        isLeaving.current = true;
        if (link.isConnected) {
            link.click();
            return;
        }
        // The menu the link was in has closed meanwhile.
        window.location.assign(link.href);
    }, [waitingLink]);

    return { isAsking: waitingLink !== null, stay, leave };
}
