import { useEffect, useRef } from 'react';
import { revealInStrip } from './reveal-in-strip';
import { hiddenSides, markHiddenSides, STRIP_FADE_WIDTH } from './strip-fade';

function fadeWidth(isFaded: boolean): number {
    if (isFaded) return STRIP_FADE_WIDTH;
    return 0;
}

function revealActiveTab(strip: HTMLElement) {
    const activeTab = strip.querySelector('[aria-current="page"]');
    if (!activeTab) {
        return;
    }
    revealInStrip(strip, activeTab);
    const hidden = hiddenSides(strip);
    revealInStrip(strip, activeTab, {
        left: fadeWidth(hidden.left),
        right: fadeWidth(hidden.right),
    });
}

/**
 * Keeps the active tab (`aria-current="page"`) inside the visible part of a
 * strip that scrolls sideways: on every route change, when a tab comes or
 * goes, and whenever the strip or the active tab changes width (the chat panel
 * docking, a font that finishes loading). The row itself shrinks to the strip,
 * so its own width says nothing about the tabs.
 *
 * It also marks the sides where more tabs are hidden, for `STRIP_FADE_CLASSES`.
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
        const update = () => {
            revealActiveTab(strip);
            markHiddenSides(strip);
        };
        const markAgain = () => markHiddenSides(strip);
        update();
        strip.addEventListener('scroll', markAgain, { passive: true });

        let observer: ResizeObserver | undefined;
        if (typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(update);
            observer.observe(strip);
            const activeTab = strip.querySelector('[aria-current="page"]');
            if (activeTab) {
                observer.observe(activeTab);
            }
        }
        return () => {
            strip.removeEventListener('scroll', markAgain);
            observer?.disconnect();
        };
    }, [activeHref, visibleTabsKey]);

    return stripRef;
}
