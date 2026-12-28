import type { KbDocumentBodyDto } from '@ever-works/contracts';
import {
    KB_ALWAYS_INJECTED_CLASSES,
    KB_ORG_INHERITABLE_CLASSES,
    KbReviewState,
    type KbDocumentClass,
} from '../entities/kb-types';
import type { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import { KB_TRUNCATION_MARKER } from './kb-prompt-formatter';

/** The classes a Work inherits from its organization and every prompt carries: `legal`, then `style`. */
export const KB_COMPANY_PROMPT_CLASSES: ReadonlyArray<KbDocumentClass> =
    KB_ORG_INHERITABLE_CLASSES.filter((documentClass) =>
        KB_ALWAYS_INJECTED_CLASSES.includes(documentClass),
    );

/**
 * What the documents of the organization may fill of a prompt's 16,000 characters. Terms and
 * policies are long: without a limit one of them would push out the files a person attached.
 */
export const KB_COMPANY_PROMPT_MAX_CHARS = 8_000;

/** Whether a document is one of the organization itself, not one of a Work. */
export function isCompanyDocument({
    workId,
    organizationId,
}: Pick<KbDocumentBodyDto, 'workId' | 'organizationId'>): boolean {
    return !workId && Boolean(organizationId);
}

function isAccepted(document: WorkKnowledgeDocument): boolean {
    return document.reviewState !== KbReviewState.PROPOSED;
}

function isReplaced(document: WorkKnowledgeDocument): boolean {
    return document.consolidation?.state === 'superseded';
}

/**
 * The documents of an organization and of one of its Works as the Work sees them: one per path, the
 * Work's own version in place of the organization's. A document that waits for review counts on
 * neither side, so it cannot hide the accepted one at its path.
 */
export function mergeInheritableDocuments(
    organizationDocuments: ReadonlyArray<WorkKnowledgeDocument>,
    workDocuments: ReadonlyArray<WorkKnowledgeDocument>,
): WorkKnowledgeDocument[] {
    const byPath = new Map<string, WorkKnowledgeDocument>();
    for (const document of [...organizationDocuments, ...workDocuments]) {
        if (isAccepted(document)) byPath.set(document.path, document);
    }
    return [...byPath.values()];
}

/**
 * The documents of the organization a prompt of the Work carries next to `ownDocuments`, the Work's
 * documents it carries already.
 *
 * A version of the Work that a consolidation replaced is in no prompt, so it does not stand in for
 * the organization's. The other way round, a consolidation looks at all Works at once: a document of
 * the organization can be replaced by one of another Work, which this Work never reads. It stays out
 * only when this prompt has its replacement, or the Work's own version in place of the replacement.
 */
export function companyDocumentsForPrompt(
    organizationDocuments: ReadonlyArray<WorkKnowledgeDocument>,
    workDocuments: ReadonlyArray<WorkKnowledgeDocument>,
    ownDocuments: ReadonlyArray<WorkKnowledgeDocument>,
): WorkKnowledgeDocument[] {
    const workVersions = workDocuments.filter((document) => !isReplaced(document));
    const merged = mergeInheritableDocuments(organizationDocuments, workVersions);
    const inherited = merged.filter((document) => !document.workId);
    const currentTexts = [...organizationDocuments, ...ownDocuments];
    const currentIds = new Set(currentTexts.map((document) => document.id));

    const current = inherited.filter((document) => {
        const replacementId = document.consolidation?.supersededById;
        const hasReplacement = replacementId !== undefined && currentIds.has(replacementId);
        return !isReplaced(document) || !hasReplacement;
    });
    return KB_COMPANY_PROMPT_CLASSES.flatMap((documentClass) =>
        current.filter((document) => document.kbDocumentClass === documentClass),
    );
}

/**
 * Cuts `documents` to `maxChars` together. The short ones are kept whole first, so that one long
 * text cannot push out a disclaimer. What comes after the text that was cut is left out; the order
 * stays as it is.
 */
export function fitCompanyDocuments(
    documents: ReadonlyArray<KbDocumentBodyDto>,
    maxChars: number = KB_COMPANY_PROMPT_MAX_CHARS,
): KbDocumentBodyDto[] {
    const shortestFirst = [...documents].sort((a, b) => a.body.length - b.body.length);
    const bodies = new Map<string, string>();
    let room = maxChars;
    for (const { id, body } of shortestFirst) {
        if (room <= 0) break;
        const fits = body.length <= room;
        const cut = `${body.slice(0, room)}${KB_TRUNCATION_MARKER}`;
        bodies.set(id, fits ? body : cut);
        room -= body.length;
    }
    return documents.flatMap((document) => {
        const body = bodies.get(document.id);
        return body === undefined ? [] : [{ ...document, body }];
    });
}
