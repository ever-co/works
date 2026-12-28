import { useEffect, useRef } from 'react';
import { revealInStrip } from './reveal-in-strip';

function revealActiveTab(strip: HTMLElement) {
    const activeTab = strip.querySelector('[aria-current="page"]');
    if (activeTab) {
        revealInStrip(strip, activeTab);
    }
}

/**
 * Keeps the active tab (`aria-current="page"`) inside the visible part of a
 * strip that scrolls sideways: on every route change, when a tab comes or
 * goes, and whenever the strip or the active tab changes width (the chat panel
 * docking, a font that finishes loading). The row itself shrinks to the strip,
 * so its own width says nothing about the tabs.
 */
export function useActiveTabInView<Strip extends HTMLElement>(
    activeHref: string | undefined,
    visibleTabsKey: string,
) {
    const stripRef = useRef<Strip>(null);

    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) {
            return undefined;
        }
        revealActiveTab(strip);
        if (typeof ResizeObserver === 'undefined') {
            return undefined;
        }
        const observer = new ResizeObserver(() => {
            revealActiveTab(strip);
        });
        observer.observe(strip);
        const activeTab = strip.querySelector('[aria-current="page"]');
        if (activeTab) {
            observer.observe(activeTab);
        }
        return () => {
            observer.disconnect();
        };
    }, [activeHref, visibleTabsKey]);

    return stripRef;
}
