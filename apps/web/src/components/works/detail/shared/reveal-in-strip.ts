interface HorizontalBounds {
    left: number;
    right: number;
}

/**
 * How far the strip has to scroll sideways for `item` to sit fully inside it:
 * negative toward the left edge, positive toward the right, 0 when it fits.
 */
function revealOffset(strip: HorizontalBounds, item: HorizontalBounds): number {
    if (item.left < strip.left) {
        return item.left - strip.left;
    }
    if (item.right > strip.right) {
        return item.right - strip.right;
    }
    return 0;
}

/**
 * Scrolls a strip that overflows sideways just far enough to show `item` whole.
 * `margin` is the room it keeps to both sides; at an end of the strip the
 * browser stops the scroll by itself.
 */
export function revealInStrip(strip: HTMLElement, item: Element, margin = 0) {
    const box = strip.getBoundingClientRect();
    const clear = { left: box.left + margin, right: box.right - margin };
    const offset = revealOffset(clear, item.getBoundingClientRect());
    if (offset === 0) {
        return;
    }
    // Physical pixels: the same sign moves the view the same way in a
    // right-to-left page, where `scrollLeft` counts down from 0.
    strip.scrollLeft += offset;
}
