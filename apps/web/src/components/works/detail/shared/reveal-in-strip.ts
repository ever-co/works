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
 * `covered` is the part of each side that something lies on.
 */
export function revealInStrip(
    strip: HTMLElement,
    item: Element,
    covered: HorizontalBounds = { left: 0, right: 0 },
) {
    const box = strip.getBoundingClientRect();
    const clear = { left: box.left + covered.left, right: box.right - covered.right };
    const offset = revealOffset(clear, item.getBoundingClientRect());
    if (offset === 0) {
        return;
    }
    // Physical pixels: the same sign moves the view the same way in a
    // right-to-left page, where `scrollLeft` counts down from 0.
    strip.scrollLeft += offset;
}
