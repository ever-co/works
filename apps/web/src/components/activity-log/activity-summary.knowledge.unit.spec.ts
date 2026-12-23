import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { formatActivitySummary } from './activity-summary';

type SummaryInput = Pick<
    ActivityLogEntry,
    'actionType' | 'action' | 'status' | 'summary' | 'details' | 'metadata'
>;

function summaryIn(locale: string, row: SummaryInput): string {
    const t = createTranslator({
        locale,
        messages: localeMessages(locale),
        namespace: 'dashboard.activity.summary',
    });
    return formatActivitySummary(row, t);
}

const DOCUMENT = {
    documentId: 'doc-1',
    workId: 'work-1',
    organizationId: null,
    title: 'Refund policy',
};

function documentRow(
    actionType: string,
    summary: string,
    details: Record<string, unknown>,
): SummaryInput {
    return { actionType, action: actionType, status: 'completed', summary, details };
}

describe('Activity summary of knowledge document rows', () => {
    it.each([
        [
            'a moved document',
            documentRow(
                'kb_document_updated',
                'Moved knowledge document Refund policy from a.md to b.md',
                {
                    ...DOCUMENT,
                    changedFields: ['path', 'slug'],
                    previousPath: 'policies/refunds.md',
                    path: 'policies/refund-policy.md',
                },
            ),
            'Refund policy: Moved from policies/refunds.md to policies/refund-policy.md',
            'Refund policy: Verschoben von policies/refunds.md nach policies/refund-policy.md',
        ],
        [
            'an edited document',
            documentRow('kb_document_updated', 'Updated knowledge document Refund policy', {
                ...DOCUMENT,
                changedFields: ['body'],
                revision: 4,
            }),
            'Refund policy: Edited',
            'Refund policy: Bearbeitet',
        ],
        [
            'an archived document',
            documentRow('kb_document_archived', 'Archived knowledge document Refund policy', {
                ...DOCUMENT,
                folderId: null,
            }),
            'Refund policy: Archived',
            'Refund policy: Archiviert',
        ],
        [
            'a document taken out of the archive',
            documentRow('kb_document_unarchived', 'Restored knowledge document Refund policy', {
                ...DOCUMENT,
                folderId: null,
                restoredToUnfiled: false,
            }),
            'Refund policy: Unarchived',
            'Refund policy: Aus dem Archiv geholt',
        ],
        [
            'a deleted document',
            documentRow('kb_document_deleted', 'Deleted knowledge document Refund policy', {
                ...DOCUMENT,
                path: 'policies/refunds.md',
                class: 'policy',
            }),
            'Refund policy: Deleted',
            'Refund policy: Gelöscht',
        ],
        [
            'a document created from an upload',
            documentRow('kb_document_created', 'Created KB document uploads/refunds.md', {
                documentId: 'doc-1',
                path: 'uploads/refunds.md',
                class: 'freeform',
                source: 'imported',
                title: 'Refund policy',
            }),
            'Refund policy: Created from an uploaded file',
            'Refund policy: Aus einer hochgeladenen Datei erstellt',
        ],
        [
            'a filed document',
            documentRow('kb_document_filed', 'Filed knowledge document Refund policy', {
                ...DOCUMENT,
                fromFolderId: null,
                toFolderId: 'folder-1',
            }),
            'Refund policy: Filed in a folder',
            'Refund policy: In einem Ordner abgelegt',
        ],
        [
            'an exported document',
            documentRow('kb_document_exported', 'Exported knowledge document Refund policy', {
                ...DOCUMENT,
                documentIds: ['doc-1'],
                format: 'md',
                documentCount: 1,
                missingCount: 0,
            }),
            'Refund policy: Exported',
            'Refund policy: Exportiert',
        ],
        [
            'the links rewritten after a move',
            documentRow(
                'kb_wikilink_rewritten',
                'Updated links to policies/refund-policy.md in 3 documents',
                {
                    ...DOCUMENT,
                    oldPath: 'policies/refunds.md',
                    newPath: 'policies/refund-policy.md',
                    documentsTouched: 3,
                },
            ),
            'Refund policy: Links updated in 3 documents',
            'Refund policy: Links in 3 Dokumenten aktualisiert',
        ],
    ])('names %s and says what happened in the page language', (_name, row, english, german) => {
        expect(summaryIn('en', row)).toBe(english);
        expect(summaryIn('de', row)).toBe(german);
    });

    it('says one document when the links of one were rewritten', () => {
        const row = documentRow('kb_wikilink_rewritten', 'Updated links to b.md in 1 document', {
            ...DOCUMENT,
            oldPath: 'a.md',
            newPath: 'b.md',
            documentsTouched: 1,
        });

        expect(summaryIn('en', row)).toBe('Refund policy: Links updated in 1 document');
        expect(summaryIn('ru', row)).toBe('Refund policy: Ссылки обновлены в 1 документе');
    });

    it('says the document was taken out of its folder when the filed row has no folder', () => {
        const row = documentRow('kb_document_filed', 'Filed knowledge document Refund policy', {
            ...DOCUMENT,
            fromFolderId: 'folder-1',
            toFolderId: null,
        });

        expect(summaryIn('en', row)).toBe('Refund policy: Taken out of its folder');
        expect(summaryIn('de', row)).toBe('Refund policy: Aus dem Ordner entfernt');
    });

    it('keeps the stored summary of a filed row that does not say where the document went', () => {
        const row = documentRow('kb_document_filed', 'Filed knowledge document Refund policy', {
            ...DOCUMENT,
            fromFolderId: 'folder-1',
        });

        expect(summaryIn('de', row)).toBe('Filed knowledge document Refund policy');
    });

    it('keeps the stored summary of a row written before rows kept the title', () => {
        const row = documentRow(
            'kb_document_archived',
            'Archived knowledge document Refund policy',
            {
                documentId: 'doc-1',
                workId: 'work-1',
                organizationId: null,
                folderId: null,
            },
        );

        expect(summaryIn('de', row)).toBe('Archived knowledge document Refund policy');
    });

    it('keeps the stored summary of a row whose title is empty', () => {
        const row = documentRow('kb_document_archived', 'Archived knowledge document', {
            ...DOCUMENT,
            title: '  ',
            folderId: null,
        });

        expect(summaryIn('de', row)).toBe('Archived knowledge document');
    });

    it('keeps the stored summary of a kind it has no sentence for', () => {
        const created = documentRow('kb_document_created', 'Created KB document notes.md', {
            ...DOCUMENT,
            source: 'typed',
        });
        const uploaded = documentRow('kb_upload_created', 'Uploaded notes.pdf', {
            ...DOCUMENT,
            uploadId: 'up-1',
        });
        const linksWithoutCount = documentRow('kb_wikilink_rewritten', 'Updated links to b.md', {
            ...DOCUMENT,
            newPath: 'b.md',
        });

        expect(summaryIn('de', created)).toBe('Created KB document notes.md');
        expect(summaryIn('de', uploaded)).toBe('Uploaded notes.pdf');
        expect(summaryIn('de', linksWithoutCount)).toBe('Updated links to b.md');
    });
});
