/**
 * The list, or nothing when it is empty. An item that is sent again keeps what is left out, while
 * an empty list clears it.
 */
export function filledList<T>(list: readonly T[] | undefined): T[] | undefined {
    if (!list || list.length === 0) {
        return undefined;
    }
    return [...list];
}
