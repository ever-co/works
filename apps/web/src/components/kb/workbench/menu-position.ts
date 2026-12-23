const WINDOW_MARGIN = 8;

/** Where a menu starts on one axis: at the pointer, or as far back as it takes to end inside the window. */
export function menuStart(pointer: number, menuSize: number, windowSize: number): number {
    const lastStart = windowSize - WINDOW_MARGIN - menuSize;
    if (pointer <= lastStart) return pointer;
    return Math.max(lastStart, WINDOW_MARGIN);
}
