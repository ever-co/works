import { createHash } from 'node:crypto';

/**
 * Where the sync repository keeps a Work whose short name another Work of the account also
 * has, `works-by-owner/<owner>/<slug>/`: outside `works/`, so it never meets the folder of any
 * other short name, and an app that does not know it restores the rest as before. Short names
 * that differ only in capitals count as one there, as a disk that does not tell capitals apart
 * gives them one folder, and both folder names below it are written with {@link safeFolderName}.
 */
export const OWNER_WORKS_FOLDER = 'works-by-owner';

/** The owner folder of a Work without an owner of its own: no owner folder name is `_` alone. */
const NO_OWNER_FOLDER = '_';

/** The longest folder name written out; a longer one is a digest of its text. */
const MAX_FOLDER_NAME_LENGTH = 100;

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

/** The owner an earlier sync wrote in `works/<slug>/config.json`, with that `slug`. */
interface EarlierHolder {
    slug: string;
    owner: string;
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
    for (const [key, group] of groupBySlug(works)) {
        const earlier = earlierHolderOf(group, earlierOwnerOf);
        const heir = earlierFolderHeir(group, earlier, hasEarlierFolder);
        holders.set(key, heir ?? firstByOwner(group));
    }
    return works.map((work) => {
        if (holders.get(slugKey(work.slug)) === work) {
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
    const earlierHolders = new Map<string, EarlierHolder | null>();
    const heirs = new Map<string, SyncedWork | undefined>();
    for (const [key, group] of groupBySlug(works)) {
        const earlier = earlierHolderOf(group, earlierOwnerOf);
        earlierHolders.set(key, earlier);
        heirs.set(key, earlierFolderHeir(group, earlier, hasEarlierFolder));
    }
    return works.map((work, index) => {
        const key = slugKey(work.slug);
        const heir = heirs.get(key);
        const from = earlierFolderOf(work, heir, earlierHolders.get(key) ?? null, hasEarlierFolder);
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
 * The folder name of `text`, an owner or a short name: the same on every sync, another one for
 * every other text, also on a disk that does not tell capitals apart, and made only of `a-z`,
 * `0-9`, `-` and `_`. Small letters, digits and `-` stay; a capital becomes `_` and its small
 * letter; any other character becomes `__`, its code point in hexadecimal, and `_`. So
 * `nadia.k` and `nadia k` get `nadia__2e_k` and `nadia__20_k`. A name over 100 characters
 * becomes `__-` and the SHA-256 of the text, a form no other name takes.
 */
export function safeFolderName(text: string): string {
    let name = '';
    for (const character of text) {
        name += folderCharacter(character);
    }
    if (name.length <= MAX_FOLDER_NAME_LENGTH) {
        return name;
    }
    const digest = createHash('sha256').update(text, 'utf8').digest('hex');
    return `__-${digest}`;
}

/**
 * The text {@link safeFolderName} wrote as `name`, or `null` for a name it never writes, a
 * digest among them.
 */
export function textOfSafeFolderName(name: string): string | null {
    let text = '';
    let index = 0;
    while (index < name.length) {
        const read = readFolderCharacter(name, index);
        if (read === null) {
            return null;
        }
        text += read.character;
        index = read.next;
    }
    if (safeFolderName(text) !== name) {
        return null;
    }
    return text;
}

function readFolderCharacter(
    name: string,
    index: number,
): { character: string; next: number } | null {
    const first = name[index];
    if (first !== '_') {
        return { character: first, next: index + 1 };
    }
    const second = name[index + 1];
    if (second !== '_') {
        return { character: (second ?? '').toUpperCase(), next: index + 2 };
    }
    const end = name.indexOf('_', index + 2);
    const hex = name.slice(index + 2, end);
    const isCodePoint = end > index + 2 && /^[0-9a-f]{1,6}$/.test(hex);
    if (!isCodePoint) {
        return null;
    }
    const codePoint = Number.parseInt(hex, 16);
    if (codePoint > 0x10ffff) {
        return null;
    }
    return { character: String.fromCodePoint(codePoint), next: end + 1 };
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
    earlier: EarlierHolder | null,
    hasEarlierFolder: HasEarlierWorkFolder,
): SyncedWork | undefined {
    if (earlier === null) {
        return undefined;
    }
    const sameSlug = group.filter((work) => work.slug === earlier.slug);
    const named = namedOwner(sameSlug, earlier.owner);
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

/**
 * The owner of the first earlier `works/<slug>/` of the group, its short names taken in order:
 * one folder on a disk that does not tell capitals apart, and the same one on every sync.
 */
function earlierHolderOf(
    group: readonly SyncedWork[],
    earlierOwnerOf: (slug: string) => string | null,
): EarlierHolder | null {
    const slugs = [...new Set(group.map((work) => work.slug))].sort(compareCodeUnits);
    for (const slug of slugs) {
        const owner = earlierOwnerOf(slug);
        if (owner !== null) {
            return { slug, owner };
        }
    }
    return null;
}

function earlierFolderOf(
    work: SyncedWork,
    heir: SyncedWork | undefined,
    earlier: EarlierHolder | null,
    hasEarlierFolder: HasEarlierWorkFolder,
): string[] | null {
    if (work === heir && earlier !== null) {
        return ['works', earlier.slug];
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
    return [OWNER_WORKS_FOLDER, ownerFolder(work), safeFolderName(work.slug)];
}

function slugKey(slug: string): string {
    return slug.toLowerCase();
}

function groupBySlug(works: readonly SyncedWork[]): Map<string, SyncedWork[]> {
    const groups = new Map<string, SyncedWork[]>();
    for (const work of works) {
        const key = slugKey(work.slug);
        const group = groups.get(key) ?? [];
        group.push(work);
        groups.set(key, group);
    }
    return groups;
}

function firstByOwner(group: readonly SyncedWork[]): SyncedWork {
    const byOwner = [...group].sort(compareOwners);
    return byOwner[0];
}

/** By owner without regard to capitals, then as written, then by short name: no two tie. */
function compareOwners(a: SyncedWork, b: SyncedWork): number {
    const byKey = compareCodeUnits(ownerKey(a), ownerKey(b));
    if (byKey !== 0) {
        return byKey;
    }
    const byOwner = compareCodeUnits(a.owner ?? '', b.owner ?? '');
    if (byOwner !== 0) {
        return byOwner;
    }
    return compareCodeUnits(a.slug, b.slug);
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
        return safeFolderName(work.owner);
    }
    return NO_OWNER_FOLDER;
}
