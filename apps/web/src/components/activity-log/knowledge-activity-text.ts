/**
 * What a knowledge document's activity row says, read from the kind and the details the API stores
 * with it. The stored summary is an English sentence other readers get too, so it stays as the API
 * writes it; the web names the document and what happened to it instead. A row without the
 * document's title, written before rows kept it, answers `null` and keeps its stored summary.
 */

export type KnowledgeSummaryKey =
    | 'knowledge.moved'
    | 'knowledge.edited'
    | 'knowledge.archived'
    | 'knowledge.unarchived'
    | 'knowledge.deleted'
    | 'knowledge.createdFromUpload'
    | 'knowledge.filed'
    | 'knowledge.unfiled'
    | 'knowledge.exported'
    | 'knowledge.linksUpdated';

export interface KnowledgeSentence {
    key: KnowledgeSummaryKey;
    title: string;
    from?: string;
    to?: string;
    count?: number;
}

export interface KnowledgeActivityRowInput {
    actionType: string;
    details?: Record<string, unknown> | null;
}

/** Kinds whose sentence needs nothing beyond the document's title. */
const TITLE_ONLY_KINDS: Record<string, KnowledgeSummaryKey> = {
    kb_document_archived: 'knowledge.archived',
    kb_document_unarchived: 'knowledge.unarchived',
    kb_document_deleted: 'knowledge.deleted',
    kb_document_exported: 'knowledge.exported',
};

function isRecord(value: unknown): value is Record<string, unknown> {
    const isObject = typeof value === 'object' && value !== null;
    return isObject && !Array.isArray(value);
}

function filledText(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    if (value.trim().length === 0) {
        return null;
    }
    return value;
}

/** An update that moved the document stores the path it left; an edit stores none. */
function updateSentence(title: string, details: Record<string, unknown>): KnowledgeSentence {
    const from = filledText(details.previousPath);
    const to = filledText(details.path);
    const isMove = from !== null && to !== null;
    if (!isMove) {
        return { key: 'knowledge.edited', title };
    }
    return { key: 'knowledge.moved', title, from, to };
}

function createdSentence(
    title: string,
    details: Record<string, unknown>,
): KnowledgeSentence | null {
    const fromUpload = details.source === 'imported';
    if (!fromUpload) {
        return null;
    }
    return { key: 'knowledge.createdFromUpload', title };
}

/** Filing stores the folder the document went to; taking it out of its folder stores `null`. */
function filedSentence(title: string, details: Record<string, unknown>): KnowledgeSentence | null {
    if (details.toFolderId === null) {
        return { key: 'knowledge.unfiled', title };
    }
    const folderId = filledText(details.toFolderId);
    if (folderId === null) {
        return null;
    }
    return { key: 'knowledge.filed', title };
}

function linksSentence(title: string, details: Record<string, unknown>): KnowledgeSentence | null {
    const count = details.documentsTouched;
    if (typeof count !== 'number') {
        return null;
    }
    const isWholeCount = Number.isInteger(count) && count >= 0;
    if (!isWholeCount) {
        return null;
    }
    return { key: 'knowledge.linksUpdated', title, count };
}

export function knowledgeActivitySentence(
    row: KnowledgeActivityRowInput,
): KnowledgeSentence | null {
    const details = row.details;
    if (!isRecord(details)) {
        return null;
    }
    const title = filledText(details.title);
    if (title === null) {
        return null;
    }
    if (Object.hasOwn(TITLE_ONLY_KINDS, row.actionType)) {
        return { key: TITLE_ONLY_KINDS[row.actionType], title };
    }
    if (row.actionType === 'kb_document_updated') {
        return updateSentence(title, details);
    }
    if (row.actionType === 'kb_document_filed') {
        return filedSentence(title, details);
    }
    if (row.actionType === 'kb_document_created') {
        return createdSentence(title, details);
    }
    if (row.actionType === 'kb_wikilink_rewritten') {
        return linksSentence(title, details);
    }
    return null;
}
