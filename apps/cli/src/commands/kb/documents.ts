/**
 * The address of one document, by its id or its path. The slashes of a path are escaped too: the
 * API takes the whole path as one part of the address and does not find it otherwise.
 */
export function documentAddress(workId: string, idOrPath: string): string {
    return `/works/${encodeURIComponent(workId)}/kb/documents/${encodeURIComponent(idOrPath)}`;
}
