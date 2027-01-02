/**
 * Whether this tab changed something the library shows since it last loaded: a
 * read mark, a pin, the folder or the title of a document, or whether it is
 * there at all.
 *
 * Going back from a document, or switching to the Overview and back, can
 * restore the Library view with the rows the server rendered before the change.
 * The view asks here when it mounts and loads itself again instead of showing a
 * badge that is gone or a document in its old folder. The page keeps those rows
 * as long as it lives, so they stay outdated for every later mount too.
 */
let changeCount = 0;
let countAtLastMount = 0;
const countAtFirstMount = new WeakMap<object, number>();

export function noteLibraryChange(): void {
    changeCount += 1;
}

/** {@link noteLibraryChange} for a read mark or a pin. */
export const noteReaderStateChange = noteLibraryChange;

/**
 * `true` when something changed since `serverData` was first shown. Without
 * server data, or for data seen for the first time: since the last call.
 */
export function takeReaderStateChange(serverData?: object): boolean {
    let knownCount = countAtLastMount;
    if (serverData) {
        knownCount = countAtFirstMount.get(serverData) ?? countAtLastMount;
        countAtFirstMount.set(serverData, knownCount);
    }
    countAtLastMount = changeCount;
    return knownCount !== changeCount;
}
