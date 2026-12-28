'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';

const GAP = 4;
const SCREEN_MARGIN = 8;
/** Under this width a search field and a name no longer fit next to an icon. */
const NARROWEST = 240;
const TALLEST = 320;
const SHORTEST = 140;

export interface AnchoredPlace {
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
}

function leftEdge(anchor: HTMLElement, width: number): number {
    const box = anchor.getBoundingClientRect();
    const isRightToLeft = getComputedStyle(anchor).direction === 'rtl';
    const lastLeft = window.innerWidth - SCREEN_MARGIN - width;
    let left = box.left;
    if (isRightToLeft) {
        left = box.right - width;
    }
    return Math.max(SCREEN_MARGIN, Math.min(left, lastLeft));
}

function heightWithin(space: number): number {
    const room = space - GAP - SCREEN_MARGIN;
    return Math.max(SHORTEST, Math.min(TALLEST, room));
}

/** Where a panel belongs that opens at `anchor`: under it, or above it when there is more room there. */
function placeAt(anchor: HTMLElement): AnchoredPlace {
    const box = anchor.getBoundingClientRect();
    const widest = window.innerWidth - 2 * SCREEN_MARGIN;
    const width = Math.min(Math.max(box.width, NARROWEST), widest);
    const left = leftEdge(anchor, width);
    const spaceBelow = window.innerHeight - box.bottom;
    const spaceAbove = box.top;
    const isTightBelow = spaceBelow < TALLEST;

    if (isTightBelow && spaceAbove > spaceBelow) {
        const bottom = window.innerHeight - box.top + GAP;
        return { left, width, bottom, maxHeight: heightWithin(spaceAbove) };
    }
    return { left, width, top: box.bottom + GAP, maxHeight: heightWithin(spaceBelow) };
}

/**
 * Keeps a `position: fixed` panel at the control that opened it, also while the page scrolls or
 * the window changes its size. Call `place()` right before opening, so the first paint is right.
 */
export function useAnchoredPlace(anchorRef: RefObject<HTMLElement | null>, isOpen: boolean) {
    const [style, setStyle] = useState<AnchoredPlace | null>(null);

    const place = useCallback(() => {
        const anchor = anchorRef.current;
        if (anchor) setStyle(placeAt(anchor));
    }, [anchorRef]);

    useEffect(() => {
        if (!isOpen) return;
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        return () => {
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('resize', place);
        };
    }, [isOpen, place]);

    return { style, place };
}
