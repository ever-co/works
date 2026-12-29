/**
 * Whether this tab marked or pinned something since the library last loaded.
 *
 * Going back from a document, or switching to the Overview and back, can
 * restore the Library view with the rows the server rendered before the change.
 * The view asks here when it mounts and loads itself again instead of showing a
 * badge that is gone. The page keeps those rows as long as it lives, so they
 * stay outdated for every later mount too.
 */
let changeCount = 0;
let countAtLastMount = 0;
const countAtFirstMount = new WeakMap<object, number>();

export function noteReaderStateChange(): void {
    changeCount += 1;
}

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
