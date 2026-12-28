import {
    KB_ORG_INHERITABLE_CLASSES,
    type KbDocumentBodyDto,
    type KbDocumentClass,
    type KbDocumentDto,
    type UpdateKbDocumentInput,
} from '@ever-works/contracts';

/** The part of a company document its editor changes. */
export interface CompanyDocumentFields {
    title: string;
    class: KbDocumentClass;
    description: string;
    body: string;
}

/** What the page says about who reads the document (`dashboard.memoryPage.companyDocument`). */
export type CompanyDocumentStateKey =
    'stateActive' | 'stateDraft' | 'stateArchived' | 'stateProposed' | 'stateMemoryOnly';

export function isInheritedByWorks(documentClass: KbDocumentClass): boolean {
    const inheritable: readonly KbDocumentClass[] = KB_ORG_INHERITABLE_CLASSES;
    return inheritable.includes(documentClass);
}

export function companyDocumentState(
    document: Pick<KbDocumentDto, 'class' | 'status' | 'reviewState'>,
): CompanyDocumentStateKey {
    if (document.status === 'archived') return 'stateArchived';
    if (!isInheritedByWorks(document.class)) return 'stateMemoryOnly';
    if (document.reviewState === 'proposed') return 'stateProposed';
    if (document.status === 'draft') return 'stateDraft';
    return 'stateActive';
}

export function companyDocumentFields(document: KbDocumentBodyDto): CompanyDocumentFields {
    return {
        title: document.title,
        class: document.class,
        description: document.description ?? '',
        body: document.body,
    };
}

/** Only what differs from the saved document, so a title edit never touches the text. */
export function companyDocumentChanges(
    fields: CompanyDocumentFields,
    saved: KbDocumentBodyDto,
): UpdateKbDocumentInput {
    const before = companyDocumentFields(saved);
    const changes: UpdateKbDocumentInput = {};
    const title = fields.title.trim();
    const description = fields.description.trim();
    if (title !== before.title) changes.title = title;
    if (fields.class !== before.class) changes.class = fields.class;
    if (description !== before.description.trim()) changes.description = description || null;
    if (fields.body !== before.body) changes.body = fields.body;
    return changes;
}

export function hasChanges(changes: UpdateKbDocumentInput): boolean {
    return Object.keys(changes).length > 0;
}

/** `CreateKbDocumentDto` limits (`packages/agent/src/dto/kb.dto.ts`). */
export const COMPANY_DOCUMENT_LIMITS = { title: 255, description: 2000 } as const;
