import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const FILES_NOTE_MAX_FILES = 10;
export const FILES_NOTE_MAX_LENGTH = 8000;
const FILES_NOTE_TTL_MS = 60 * 60 * 1000;

export interface NotedFile {
    /** The name under which the storage keeps the file. */
    stored: string;
    /** The name the person knows. */
    name: string;
    type: string;
}

export interface FilesNote {
    v: 1;
    /** The upload account the files belong to. */
    owner: string;
    files: NotedFile[];
    /** Unix ms expiry. */
    exp: number;
}

/**
 * A signed note that lets another account take over files of an upload account.
 *
 * The home page uploads a visitor's files under an anonymous upload account; the start creates the
 * visitor's real guest account on another origin, which cannot read them. The note names the files
 * and is signed by this server, so whoever holds it can use exactly these files for one hour,
 * without the upload account's token ever travelling in an address.
 *
 * Secret: the auth secret every deployment has, separated by a label from its other uses. Without
 * one, minting answers 503 and every note is refused.
 */
@Injectable()
export class FilesNoteService {
    mint(
        owner: string,
        files: NotedFile[],
        now: number = Date.now(),
    ): { filesNote: string; expiresAt: string } {
        const key = this.key();
        if (!key) {
            throw new ServiceUnavailableException('files_note_unavailable');
        }
        const exp = now + FILES_NOTE_TTL_MS;
        const note: FilesNote = { v: 1, owner, files, exp };
        const body = Buffer.from(JSON.stringify(note), 'utf8').toString('base64url');
        const mac = createHmac('sha256', key).update(body).digest('base64url');
        return { filesNote: `${body}.${mac}`, expiresAt: new Date(exp).toISOString() };
    }

    /** The note, or null for anything that is not a valid note of this server right now. */
    verify(filesNote: string, now: number = Date.now()): FilesNote | null {
        const key = this.key();
        const parts = filesNote.split('.');
        const isReadable = filesNote.length <= FILES_NOTE_MAX_LENGTH && parts.length === 2;
        if (!key || !isReadable) return null;

        const [body, mac] = parts;
        const expected = createHmac('sha256', key).update(body).digest();
        const provided = Buffer.from(mac, 'base64url');
        if (provided.length !== expected.length) return null;
        if (!timingSafeEqual(expected, provided)) return null;

        const note = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as FilesNote;
        if (now >= note.exp) return null;
        return note;
    }

    private key(): Buffer | null {
        const secret = process.env.BETTER_AUTH_SECRET || process.env.AUTH_SECRET;
        if (!secret || secret.length < 16) return null;
        return createHmac('sha256', secret).update('ever-works:files-note:v1').digest();
    }
}
