/**
 * Whether this tab marked or pinned something since the library last loaded.
 *
 * Going back from a document can restore the Library view with the rows the
 * server rendered before the document was opened. The view asks here when it
 * mounts and loads itself again instead of showing a badge that is gone.
 */
let changed = false;

export function noteReaderStateChange(): void {
    changed = true;
}

/** `true` once after a change, then `false` until the next one. */
export function takeReaderStateChange(): boolean {
    const wasChanged = changed;
    changed = false;
    return wasChanged;
}
