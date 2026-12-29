interface HiddenSides {
    left: boolean;
    right: boolean;
}

/** As wide as the fade below: a tab under it is hard to read. */
export const STRIP_FADE_WIDTH = 32;

/** Lets a strip that scrolls sideways fade out on each side where more of it is hidden. */
export const STRIP_FADE_CLASSES =
    'data-more-left:mask-l-from-[calc(100%-2rem)] data-more-right:mask-r-from-[calc(100%-2rem)]';

/** Rounded widths leave a rest of less than a pixel at the end of a strip. */
const SMALLEST_REST = 1;

/** Physical sides: in a right-to-left page `scrollLeft` counts down from 0 at the right end. */
export function hiddenSides(strip: HTMLElement): HiddenSides {
    const hiddenWidth = strip.scrollWidth - strip.clientWidth;
    if (hiddenWidth <= SMALLEST_REST) {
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
