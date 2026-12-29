import JSZip from 'jszip';

import { trimEdgeChars } from '../utils/text.utils';

/** One Markdown file of an export archive. */
export interface KbArchiveFile {
    /** Folder names from the top of the archive down. Empty = no folder. */
    folders: string[];
    filename: string;
    content: string;
    changedAt: Date;
}

export type KbArchiveMissingReason = 'deleted' | 'noAccess' | 'unreadable';

/** A document that was asked for and is not in the archive. */
export interface KbArchiveMissingDocument {
    /** The title, or the id of a document that no longer exists. */
    name: string;
    reason: KbArchiveMissingReason;
}

export const KB_ARCHIVE_MISSING_FILE = 'MISSING.txt';

const MISSING_REASON_TEXT: Record<KbArchiveMissingReason, string> = {
    deleted: 'it no longer exists',
    noAccess: 'you do not have access to its Work',
    unreadable: 'its text could not be read',
};

/** Names Windows keeps for devices, with or without an extension. */
const RESERVED_ON_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** Characters a name cannot hold on one of the systems the archive is opened on. */
const NOT_ALLOWED_IN_A_NAME = /[<>:"/\\|?*\p{Cc}]/gu;

/**
 * A name that is one plain directory or file on every system: no separator, no
 * `.` or `..`, no trailing dot or space.
 */
export function archiveName(name: string): string {
    const replaced = name.replace(NOT_ALLOWED_IN_A_NAME, '-');
    const trimmed = trimEdgeChars(replaced, ' ', '. ');
    if (trimmed.length === 0) return 'unnamed';
    if (RESERVED_ON_WINDOWS.test(trimmed)) return `${trimmed}_`;
    return trimmed;
}

/** `/Playbooks/Support` as the archive's directories, `['Playbooks', 'Support']`. */
export function archiveFolders(folderPath: string | null | undefined): string[] {
    if (!folderPath) return [];
    const names = folderPath.split('/').filter((name) => name.length > 0);
    return names.map(archiveName);
}

/** Uncompressed size of the documents, in bytes. */
export function archiveSize(files: KbArchiveFile[]): number {
    let bytes = 0;
    for (const file of files) {
        bytes += Buffer.byteLength(file.content, 'utf8');
    }
    return bytes;
}

/**
 * Where each file goes, in the given order. A name already taken in its folder
 * gets a number (`voice-2.md`), also when only the case differs: most desktops
 * would unpack `Voice.md` over `voice.md`.
 */
export function archivePaths(files: KbArchiveFile[]): string[] {
    const taken = new Set([KB_ARCHIVE_MISSING_FILE.toLowerCase()]);
    for (const file of files) {
        for (let depth = 1; depth <= file.folders.length; depth++) {
            taken.add(comparableName(file.folders.slice(0, depth).join('/')));
        }
    }
    return files.map((file) => {
        const path = freePath(file, taken);
        taken.add(comparableName(path));
        return path;
    });
}

function freePath(file: KbArchiveFile, taken: ReadonlySet<string>): string {
    const base = archiveName(file.filename.replace(/\.md$/i, ''));
    let path = [...file.folders, `${base}.md`].join('/');
    let copy = 1;
    while (taken.has(comparableName(path))) {
        copy += 1;
        path = [...file.folders, `${base}-${copy}.md`].join('/');
    }
    return path;
}

function comparableName(path: string): string {
    return path.normalize('NFC').toLowerCase();
}

/** What `MISSING.txt` says: one line for each document that is not in the archive. */
export function renderMissingDocuments(missing: KbArchiveMissingDocument[]): string {
    const lines = missing.map((document) => {
        const name = document.name.replace(/\s+/g, ' ').trim();
        return `- ${name}: ${MISSING_REASON_TEXT[document.reason]}`;
    });
    return ['These documents are not in this download:', '', ...lines, ''].join('\n');
}

/** The documents as one `.zip`, with `MISSING.txt` when some could not be included. */
export async function buildKbArchive(
    files: KbArchiveFile[],
    missing: KbArchiveMissingDocument[],
): Promise<Buffer> {
    const zip = new JSZip();
    const paths = archivePaths(files);
    files.forEach((file, index) => {
        zip.file(paths[index], file.content, { date: file.changedAt });
    });
    if (missing.length > 0) {
        zip.file(KB_ARCHIVE_MISSING_FILE, renderMissingDocuments(missing));
    }
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
