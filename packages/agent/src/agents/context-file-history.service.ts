import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import {
    ContextFileRevisionRepository,
    type ContextFileRevisionSummary,
    type ContextFileTarget,
} from '../database/repositories/context-file-revision.repository';
import type {
    ContextFileAuthorKind,
    ContextFileRevision,
} from '../entities/context-file-revision.entity';
import {
    CONTEXT_FILE_REVISION_KEEP,
    CONTEXT_FILE_REVISION_KEEP_DAYS,
} from '../entities/context-file-types';

/** Saves of one person go into one version for this long after the first of them. */
export const CONTEXT_FILE_WRITING_SESSION_MS = 10 * 60 * 1000;

/** A save that takes away more of the text than this starts a version of its own. */
export const CONTEXT_FILE_REPLACED_CHARACTERS_MAX = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ContextFileOwner {
    userId: string;
    tenantId?: string | null;
    organizationId?: string | null;
    agentId?: string | null;
}

export interface ContextFileAuthor {
    kind: ContextFileAuthorKind;
    userId?: string | null;
    agentId?: string | null;
}

export interface ContextFileSave {
    target: ContextFileTarget;
    owner: ContextFileOwner;
    author: ContextFileAuthor;
    /** The text the save replaced. */
    previousBody: string;
    /** When the file, or at least its Agent, was last changed before this save. */
    previousSavedAt: Date | null;
    body: string;
    /** Never joined with the version before it: a restored version is one of its own. */
    ownVersion?: boolean;
}

/** One line of the list of versions. */
export interface ContextFileVersion extends ContextFileRevisionSummary {
    /** The text the file has now. */
    current: boolean;
}

/**
 * The earlier versions of a context file (AW-07, FR-38 and FR-39).
 *
 * Every save keeps the saved text. The Instructions tab saves less than a second after the last
 * key, so the saves of one person within ten minutes are one version, unless a save takes away a
 * good part of the text: what was there before then stays in a version of its own.
 */
@Injectable()
export class ContextFileHistoryService {
    constructor(private readonly revisions: ContextFileRevisionRepository) {}

    async recordSave(save: ContextFileSave): Promise<void> {
        if (save.body === save.previousBody) return;
        const now = new Date();
        const newest = await this.revisions.findNewest(save.target);
        const newestIsReplaced = newest?.contentHash === hashOfText(save.previousBody);
        if (!newestIsReplaced) {
            await this.keepUnrecordedText(save, now);
        }
        const continues = newestIsReplaced && continuesWriting(newest, save, now);
        if (newest && continues) {
            await this.revisions.replaceText(newest.id, {
                body: save.body,
                characters: save.body.length,
                contentHash: hashOfText(save.body),
                savedAt: now,
            });
            return;
        }
        await this.insert(save, save.author, save.body, now);
    }

    /** Keep a text among the versions without making it the text of the file. */
    async keepAside(
        file: Pick<ContextFileSave, 'target' | 'owner' | 'author'>,
        body: string,
    ): Promise<void> {
        const keptAlready = await this.revisions.findNewestIdWithText(
            file.target,
            hashOfText(body),
        );
        if (keptAlready) return;
        await this.insert(file, file.author, body, new Date());
    }

    async list(
        target: ContextFileTarget,
        currentBody: string,
        page: { limit: number; offset: number },
    ): Promise<{ versions: ContextFileVersion[]; total: number }> {
        const [{ rows, total }, currentId] = await Promise.all([
            this.revisions.list(target, page),
            this.revisions.findNewestIdWithText(target, hashOfText(currentBody)),
        ]);
        const versions = rows.map((row) => ({ ...row, current: row.id === currentId }));
        return { versions, total };
    }

    async get(target: ContextFileTarget, revisionId: string): Promise<ContextFileRevision | null> {
        return this.revisions.findOne(target, revisionId);
    }

    /**
     * The text a save replaced has no version when it was written before versions were kept, or by
     * an import. This is the last moment to keep it.
     */
    private async keepUnrecordedText(save: ContextFileSave, now: Date): Promise<void> {
        if (save.previousBody === '') return;
        const kept = await this.revisions.findNewestIdWithText(
            save.target,
            hashOfText(save.previousBody),
        );
        if (kept) return;
        const justBefore = new Date(now.getTime() - 1);
        const lastChange = save.previousSavedAt ?? justBefore;
        const savedAt = lastChange < justBefore ? lastChange : justBefore;
        await this.insert(save, { kind: 'system' }, save.previousBody, savedAt);
    }

    private async insert(
        file: Pick<ContextFileSave, 'target' | 'owner'>,
        author: ContextFileAuthor,
        body: string,
        savedAt: Date,
    ): Promise<void> {
        await this.revisions.insert({
            userId: file.owner.userId,
            tenantId: file.owner.tenantId ?? null,
            organizationId: file.owner.organizationId ?? null,
            agentId: file.owner.agentId ?? null,
            targetType: file.target.targetType,
            targetId: file.target.targetId,
            fileKey: file.target.fileKey,
            body,
            characters: body.length,
            contentHash: hashOfText(body),
            authorKind: author.kind,
            authorUserId: author.userId ?? null,
            authorAgentId: author.agentId ?? null,
            startedAt: savedAt,
            savedAt,
        });
        const keepAfter = new Date(Date.now() - CONTEXT_FILE_REVISION_KEEP_DAYS * DAY_MS);
        await this.revisions.prune(file.target, CONTEXT_FILE_REVISION_KEEP, keepAfter);
    }
}

function hashOfText(text: string): string {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

function continuesWriting(
    newest: ContextFileRevision | null,
    save: ContextFileSave,
    now: Date,
): boolean {
    if (!newest || save.ownVersion) return false;
    const isPerson = save.author.kind === 'user' && newest.authorKind === 'user';
    const isSamePerson = isPerson && newest.authorUserId === save.author.userId;
    const age = now.getTime() - newest.startedAt.getTime();
    const isRecent = age < CONTEXT_FILE_WRITING_SESSION_MS;
    const replaced = replacedCharacters(save.previousBody, save.body);
    const keepsText = replaced <= CONTEXT_FILE_REPLACED_CHARACTERS_MAX;
    return isSamePerson && isRecent && keepsText;
}

/** How much of `before` is gone: what lies between the common start and the common end. */
function replacedCharacters(before: string, after: string): number {
    const shortest = Math.min(before.length, after.length);
    let start = 0;
    while (start < shortest && before[start] === after[start]) start += 1;
    let end = 0;
    const longestEnd = shortest - start;
    while (end < longestEnd && before.at(-1 - end) === after.at(-1 - end)) end += 1;
    return before.length - start - end;
}
