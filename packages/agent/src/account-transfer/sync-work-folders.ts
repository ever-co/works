import { createHash } from 'node:crypto';

/**
 * Where the sync repository keeps a Work whose short name another Work of the account also
 * has, `works-by-owner/<owner>/<slug>/`: outside `works/`, so it never meets the folder of any
 * other short name, and an app that does not know it restores the rest as before.
 */
export const OWNER_WORKS_FOLDER = 'works-by-owner';

/** The owner folder of a Work without an owner of its own: no owner folder name is `_` alone. */
const NO_OWNER_FOLDER = '_';

/** The longest owner folder name written out; a longer one is a digest of the owner. */
const MAX_OWNER_FOLDER_LENGTH = 100;

/** Answers whether an earlier sync wrote a Work in the folder at `segments`. */
export type HasEarlierWorkFolder = (segments: readonly string[]) => boolean;

/** What a Work's folder gets before this sync writes it, when it holds files of another Work. */
export interface WorkFolderSeed {
    /** The folder of the Work's own files from the earlier sync, `null` when it had none. */
    from: string[] | null;
}

const noEarlierWorkFolder: HasEarlierWorkFolder = () => false;

export interface SyncedWork {
    slug: string;
    owner?: string | null;
}

/**
 * The folder of each Work, as path segments from the repository root, in the order of
 * `works`: `works/<slug>` for one Work of each short name, `works-by-owner/<owner>/<slug>` for
 * the others. The Work whose files the earlier `works/<slug>/` holds keeps that folder (see
 * {@link earlierFolderHeir}); without such a Work, the one whose owner comes first in order of
 * name does, so every sync chooses the same whatever the order of the export. `earlierOwnerOf`
 * answers `null` when there is no earlier config, and `''` for one without an owner.
 */
export function syncWorkFolders(
    works: readonly SyncedWork[],
    earlierOwnerOf: (slug: string) => string | null,
    hasEarlierFolder: HasEarlierWorkFolder = noEarlierWorkFolder,
): string[][] {
    const holders = new Map<string, SyncedWork>();
    for (const [slug, group] of groupBySlug(works)) {
        const heir = earlierFolderHeir(group, earlierOwnerOf(slug), hasEarlierFolder);
        holders.set(slug, heir ?? firstByOwner(group));
    }
    return works.map((work) => {
        if (holders.get(work.slug) === work) {
            return ['works', work.slug];
        }
        return ownerSegments(work);
    });
}

/**
 * For each Work of `works`, with `folders` from {@link syncWorkFolders}: `null` when its folder
 * holds its own files or none, else what the folder gets before it is written, so that a part
 * the sync keeps from the earlier one is always the Work's own. That is the files of the folder
 * the Work had, as when it takes over `works/<slug>/` from a Work that was deleted or moved, or
 * nothing, for a Work new to a `works/<slug>/` that holds the files of another Work.
 */
export function workFolderSeeds(
    works: readonly SyncedWork[],
    folders: readonly string[][],
    earlierOwnerOf: (slug: string) => string | null,
    hasEarlierFolder: HasEarlierWorkFolder,
): (WorkFolderSeed | null)[] {
    const heirs = new Map<string, SyncedWork | undefined>();
    for (const [slug, group] of groupBySlug(works)) {
        heirs.set(slug, earlierFolderHeir(group, earlierOwnerOf(slug), hasEarlierFolder));
    }
    return works.map((work, index) => {
        const heir = heirs.get(work.slug);
        const from = earlierFolderOf(work, heir, hasEarlierFolder);
        const target = folders[index];
        if (from !== null) {
            if (sameSegments(from, target)) {
                return null;
            }
            return { from };
        }
        const holdsAnotherWork = target[0] === 'works' && heir !== undefined;
        if (holdsAnotherWork) {
            return { from: null };
        }
        return null;
    });
}

/**
 * The folder name of `owner`: the same on every sync, another one for every other owner, also
 * on a disk that does not tell capitals apart, and made only of `a-z`, `0-9`, `-` and `_`.
 * Small letters, digits and `-` stay; a capital becomes `_` and its small letter; any other
 * character becomes `__`, its code point in hexadecimal, and `_`. So `nadia.k` and `nadia k`
 * get `nadia__2e_k` and `nadia__20_k`. A name over 100 characters becomes `__-` and the
 * SHA-256 of the owner, a form no other owner name takes.
 */
export function ownerFolderName(owner: string): string {
    let name = '';
    for (const character of owner) {
        name += folderCharacter(character);
    }
    if (name.length <= MAX_OWNER_FOLDER_LENGTH) {
        return name;
    }
    const digest = createHash('sha256').update(owner, 'utf8').digest('hex');
    return `__-${digest}`;
}

function folderCharacter(character: string): string {
    if (/^[a-z0-9-]$/.test(character)) {
        return character;
    }
    if (/^[A-Z]$/.test(character)) {
        return `_${character.toLowerCase()}`;
    }
    const codePoint = character.codePointAt(0) ?? 0;
    return `__${codePoint.toString(16)}_`;
}

/**
 * The Work whose files the earlier `works/<slug>/` holds: the one whose owner its config names,
 * else, once that owner left the group, the only Work of the name without an earlier folder
 * of its own, as the Work moved to another owner. `undefined` when no earlier config tells, or
 * when more than one Work could be it.
 */
function earlierFolderHeir(
    group: readonly SyncedWork[],
    earlierOwner: string | null,
    hasEarlierFolder: HasEarlierWorkFolder,
): SyncedWork | undefined {
    if (earlierOwner === null) {
        return undefined;
    }
    const named = namedOwner(group, earlierOwner);
    if (named) {
        return named;
    }
    const withoutFolder = group.filter((work) => !hasEarlierFolder(ownerSegments(work)));
    if (withoutFolder.length === 1) {
        return withoutFolder[0];
    }
    return undefined;
}

/** The Work of `owner`, written exactly so first, as `Nadia.K` and `nadia.k` are two owners. */
function namedOwner(group: readonly SyncedWork[], owner: string): SyncedWork | undefined {
    const exact = group.find((work) => (work.owner ?? '') === owner);
    if (exact) {
        return exact;
    }
    return group.find((work) => ownerKey(work) === owner.toLowerCase());
}

function earlierFolderOf(
    work: SyncedWork,
    heir: SyncedWork | undefined,
    hasEarlierFolder: HasEarlierWorkFolder,
): string[] | null {
    if (work === heir) {
        return ['works', work.slug];
    }
    const own = ownerSegments(work);
    if (hasEarlierFolder(own)) {
        return own;
    }
    return null;
}

function sameSegments(a: readonly string[], b: readonly string[]): boolean {
    const isSameLength = a.length === b.length;
    return isSameLength && a.every((segment, index) => segment === b[index]);
}

function ownerSegments(work: SyncedWork): string[] {
    return [OWNER_WORKS_FOLDER, ownerFolder(work), work.slug];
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

function firstByOwner(group: readonly SyncedWork[]): SyncedWork {
    const byOwner = [...group].sort(compareOwners);
    return byOwner[0];
}

/** By owner without regard to capitals, then as written, so no two owners tie. */
function compareOwners(a: SyncedWork, b: SyncedWork): number {
    const byKey = compareCodeUnits(ownerKey(a), ownerKey(b));
    if (byKey !== 0) {
        return byKey;
    }
    return compareCodeUnits(a.owner ?? '', b.owner ?? '');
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
        return ownerFolderName(work.owner);
    }
    return NO_OWNER_FOLDER;
}
