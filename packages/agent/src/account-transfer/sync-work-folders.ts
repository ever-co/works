/**
 * Where the sync repository keeps a Work whose short name another Work of the account also
 * has, `works-by-owner/<owner>/<slug>/`: outside `works/`, so it never meets the folder of any
 * other short name, and an app that does not know it restores the rest as before.
 */
export const OWNER_WORKS_FOLDER = 'works-by-owner';

/** The owner folder of a Work without an owner of its own: no Git login holds an underscore. */
const NO_OWNER_FOLDER = '_';

export interface SyncedWork {
    slug: string;
    owner?: string | null;
}

/**
 * The folder of each Work, as path segments from the repository root, in the order of
 * `works`: `works/<slug>` for one Work of each short name, `works-by-owner/<owner>/<slug>` for
 * the others. The Work whose owner the earlier `works/<slug>/config.json` names keeps that
 * folder; without such a Work, the one whose owner comes first in order of name does, so every
 * sync chooses the same whatever the order of the export. `earlierOwnerOf` answers `null` when
 * there is no earlier config, and `''` for one without an owner.
 */
export function syncWorkFolders(
    works: readonly SyncedWork[],
    earlierOwnerOf: (slug: string) => string | null,
): string[][] {
    const holders = new Map<string, SyncedWork>();
    for (const [slug, group] of groupBySlug(works)) {
        holders.set(slug, folderHolder(group, earlierOwnerOf(slug)));
    }
    return works.map((work) => {
        if (holders.get(work.slug) === work) {
            return ['works', work.slug];
        }
        return [OWNER_WORKS_FOLDER, ownerFolder(work), work.slug];
    });
}

function groupBySlug(works: readonly SyncedWork[]): Map<string, SyncedWork[]> {
    const groups = new Map<string, SyncedWork[]>();
    for (const work of works) {
        const group = groups.get(work.slug) ?? [];
        group.push(work);
        groups.set(work.slug, group);
    }
    return groups;
}

function folderHolder(group: readonly SyncedWork[], earlierOwner: string | null): SyncedWork {
    if (earlierOwner !== null) {
        const earlierHolder = group.find((work) => ownerKey(work) === earlierOwner.toLowerCase());
        if (earlierHolder) {
            return earlierHolder;
        }
    }
    const byOwner = [...group].sort((a, b) => compareCodeUnits(ownerKey(a), ownerKey(b)));
    return byOwner[0];
}

/** Orders two texts by their code units, the same on every server whatever its language. */
function compareCodeUnits(a: string, b: string): number {
    if (a < b) {
        return -1;
    }
    if (a > b) {
        return 1;
    }
    return 0;
}

function ownerKey(work: SyncedWork): string {
    return (work.owner ?? '').toLowerCase();
}

function ownerFolder(work: SyncedWork): string {
    if (work.owner) {
        return work.owner;
    }
    return NO_OWNER_FOLDER;
}
