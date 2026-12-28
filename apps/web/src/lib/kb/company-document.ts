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

/** The fields that differ from the saved document, as the person typed them. */
export function changedFields(
    fields: CompanyDocumentFields,
    saved: KbDocumentBodyDto,
): Partial<CompanyDocumentFields> {
    const before = companyDocumentFields(saved);
    const changed: Partial<CompanyDocumentFields> = {};
    if (fields.title.trim() !== before.title) changed.title = fields.title;
    if (fields.class !== before.class) changed.class = fields.class;
    if (fields.description.trim() !== before.description.trim()) {
        changed.description = fields.description;
    }
    if (fields.body !== before.body) changed.body = fields.body;
    return changed;
}

/** What a save sends: only the changed fields, so a title edit never touches the text. */
export function companyDocumentChanges(
    changed: Partial<CompanyDocumentFields>,
): UpdateKbDocumentInput {
    const { title, description, ...rest } = changed;
    const changes: UpdateKbDocumentInput = { ...rest };
    if (title !== undefined) changes.title = title.trim();
    if (description !== undefined) changes.description = description.trim() || null;
    return changes;
}

export function hasChanges(changed: Partial<CompanyDocumentFields>): boolean {
    return Object.keys(changed).length > 0;
}

/** `CreateKbDocumentDto` limits (`packages/agent/src/dto/kb.dto.ts`). */
export const COMPANY_DOCUMENT_LIMITS = { title: 255, description: 2000 } as const;
