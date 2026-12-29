interface HiddenSides {
    left: boolean;
    right: boolean;
}

/** The 2rem below in pixels. */
const FADE_WIDTH = 32;

/** Lets a strip that scrolls sideways fade out on each side where more of it is hidden. */
export const STRIP_FADE_CLASSES =
    'data-more-left:mask-l-from-[calc(100%-2rem)] data-more-right:mask-r-from-[calc(100%-2rem)]';

/** Rounded widths leave a rest of less than a pixel at the end of a strip. */
const SMALLEST_REST = 1;

function hiddenWidthOf(strip: HTMLElement): number {
    const hiddenWidth = strip.scrollWidth - strip.clientWidth;
    if (hiddenWidth <= SMALLEST_REST) return 0;
    return hiddenWidth;
}

/** The room a tab needs beside it so that the fade does not lie on it. */
export function fadeWidth(strip: HTMLElement): number {
    if (hiddenWidthOf(strip) === 0) return 0;
    return FADE_WIDTH;
}

/** Physical sides: in a right-to-left page `scrollLeft` counts down from 0 at the right end. */
export function hiddenSides(strip: HTMLElement): HiddenSides {
    const hiddenWidth = hiddenWidthOf(strip);
    if (hiddenWidth === 0) {
        return { left: false, right: false };
    }
    const isRightToLeft = getComputedStyle(strip).direction === 'rtl';
    let hiddenLeft = strip.scrollLeft;
    if (isRightToLeft) {
        hiddenLeft += hiddenWidth;
    }
    return {
        left: hiddenLeft > SMALLEST_REST,
        right: hiddenWidth - hiddenLeft > SMALLEST_REST,
    };
}

/** Says on the strip itself where more is hidden, for `STRIP_FADE_CLASSES`. */
export function markHiddenSides(strip: HTMLElement): void {
    const hidden = hiddenSides(strip);
    strip.toggleAttribute('data-more-left', hidden.left);
    strip.toggleAttribute('data-more-right', hidden.right);
}
