import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';
import { CompanyDocumentEditor } from '@/components/memory/company-documents/CompanyDocumentEditor';
import { CompanyDocumentNotice } from '@/components/memory/company-documents/CompanyDocumentNotice';
import { CompanyDocumentReadMark } from '@/components/memory/company-documents/CompanyDocumentReadMark';
import { KbDocumentView } from '@/components/works/detail/kb/KbDocumentView';
import { Link, redirect } from '@/i18n/navigation';
import { kbAPI } from '@/lib/api/kb';
import { knowledgeLibraryAPI } from '@/lib/api/knowledge-library';
import type { KbLibraryDocumentDto } from '@/lib/api/knowledge-library-types';
import { ApiResponseError } from '@/lib/api/server-api';
import { ROUTES } from '@/lib/constants';
import { inCurrentWorkspace } from '@/lib/current-workspace';
import { companyDocumentState } from '@/lib/kb/company-document';
import { libraryDocumentHref } from '@/lib/kb/document-href';

type Params = Promise<{ docId: string; locale: string }>;

/** What the API answers for an address that names no document of the active organization. */
const NOT_THERE_STATUSES = [400, 404];

function isNotThere(error: unknown): boolean {
    return error instanceof ApiResponseError && NOT_THERE_STATUSES.includes(error.statusCode);
}

async function orNull<T>(request: Promise<T>): Promise<T | null> {
    try {
        return await request;
    } catch (error) {
        if (isNotThere(error)) return null;
        throw error;
    }
}

const findDocument = cache((docId: string): Promise<KbLibraryDocumentDto | null> =>
    orNull(knowledgeLibraryAPI.getDocument(docId)),
);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { docId } = await params;
    const document = await findDocument(docId).catch(() => null);
    if (document) return { title: document.title };
    const t = await getTranslations('dashboard.memoryPage.companyDocument');
    return { title: t('heading') };
}

/**
 * One document of the organization itself. Every member reads it; who may
 * change the organization's Knowledge Base gets the editor. The API decides
 * both again on every request.
 */
export default async function CompanyDocumentPage({ params }: { params: Params }) {
    const { docId, locale } = await params;
    const row = await findDocument(docId);
    if (!row) notFound();
    if (row.workId) redirect({ href: await inCurrentWorkspace(libraryDocumentHref(row)), locale });
    const organizationId = row.organizationId;
    if (!organizationId) notFound();

    const [document, t] = await Promise.all([
        orNull(kbAPI.getOrganizationDocument(organizationId, row.id)),
        getTranslations('dashboard.memoryPage.companyDocument'),
    ]);
    // Somebody deleted it between the two requests.
    if (!document) notFound();
    const isLocked = document.locked && document.lockMode !== 'additions-only';
    const isEditable = row.canEdit && !isLocked;
    const readRevision = row.readState === 'read' ? row.revision : 0;

    return (
        <div className="flex max-w-5xl flex-col gap-4 p-4 sm:p-6 lg:p-8">
            <header className="flex flex-col gap-2">
                <Link
                    href={ROUTES.DASHBOARD_MEMORY}
                    className="inline-flex w-fit items-center gap-1.5 text-sm text-text-muted hover:text-text dark:text-text-muted-dark dark:hover:text-text-dark"
                >
                    <ArrowLeft className="h-4 w-4 rtl:rotate-180" strokeWidth={1.5} aria-hidden />
                    {t('back')}
                </Link>
                <h1 className="text-xl font-semibold text-text dark:text-text-dark">
                    {t('heading')}
                </h1>
            </header>
            {isEditable ? (
                <CompanyDocumentEditor
                    key={document.id}
                    organizationId={organizationId}
                    document={document}
                    readRevision={readRevision}
                />
            ) : (
                <>
                    <CompanyDocumentReadMark
                        documentId={document.id}
                        revision={document.revision ?? 1}
                        readRevision={readRevision}
                    />
                    <CompanyDocumentNotice testId="company-document-state">
                        {t(companyDocumentState(document))}
                    </CompanyDocumentNotice>
                    <KbDocumentView doc={document} />
                </>
            )}
        </div>
    );
}
