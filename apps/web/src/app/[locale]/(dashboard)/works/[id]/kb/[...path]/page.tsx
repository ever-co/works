import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { workAPI } from '@/lib/api';
import { kbAPI } from '@/lib/api/kb';
import { ApiResponseError } from '@/lib/api/server-api';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { canEdit } from '@/lib/permissions';
import { decodeAddressPath } from '@/lib/utils/address-part';
import { WorkbenchShell } from '@/components/kb/workbench/WorkbenchShell';
import { WorkbenchUploadCoordinator } from '@/components/kb/workbench/WorkbenchUploadCoordinator';
import { KbDocumentHeader } from '@/components/kb/workbench/KbDocumentHeader';
import { TiptapEditor } from '@/components/kb/workbench/TiptapEditor';
import { KbMetadataPanel } from '@/components/kb/workbench/KbMetadataPanel';
import { KbDocumentViewerSwitch } from '@/components/kb/workbench/KbDocumentViewerSwitch';
import { KbSearchPalette } from '@/components/kb/workbench/KbSearchPalette';
import { KbReviewBanner } from '@/components/kb/workbench/KbReviewBanner';
import { KbDocumentView } from '@/components/works/detail/kb/KbDocumentView';
import type { KbDocumentBodyDto, KbUploadDto } from '@ever-works/contracts';

type Params = {
    params: Promise<{ id: string; path: string[]; locale: string }>;
};

function isNotFound(error: unknown): boolean {
    return error instanceof ApiResponseError && error.statusCode === 404;
}

/** `null` instead of a 404, so a page can look in the next place. */
async function orNull<T>(answer: Promise<T>): Promise<T | null> {
    try {
        return await answer;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

/** The document of the Organization that applies to this Work at this path. */
async function findInheritedDocument(
    workId: string,
    organizationId: string | null | undefined,
    path: string,
): Promise<KbDocumentBodyDto | null> {
    if (!organizationId) return null;
    return orNull(kbAPI.getInheritedDocument(workId, organizationId, path));
}

async function findDocumentTitle(workId: string, path: string): Promise<string | undefined> {
    const own = await orNull(kbAPI.getDocument(workId, path));
    if (own) return own.title;
    const workResponse = await workAPI.get(workId);
    const inherited = await findInheritedDocument(workId, workResponse?.work?.organizationId, path);
    return inherited?.title;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
    const { id, path } = await params;
    const t = await getTranslations('dashboard.workDetail.kb');
    const joined = decodeAddressPath(path);

    if (!joined) {
        return { title: t('workbench.metaTitle') };
    }

    try {
        const title = await findDocumentTitle(id, joined);
        return { title: `${title || joined} — ${t('workbench.metaTitle')}` };
    } catch {
        return { title: t('workbench.metaTitle') };
    }
}

/**
 * EW-641 slice A — KB workbench document detail page.
 *
 * Server component. Catch-all route `/works/[id]/kb/[...path]` —
 * accepts a `path` array because canonical doc paths look like
 * `brand/voice.md` (the `<class>/<slug>.md` shape from spec §8).
 * We rejoin with `/` and ship the value to the API verbatim; the
 * backend resolves either a UUID or the canonical path.
 *
 * Renders the three-pane workbench shell:
 *  - Left: `KbTreePanel` with `currentDocPath` so the active row is
 *    pre-highlighted and its class group opens by default.
 *  - Center: `KbDocumentHeader` (title + chips) over `TiptapEditor`
 *    (WYSIWYG, autosaves on debounce).
 *  - Right: `KbMetadataPanel` — slice B side panel covering class /
 *    tags / description / status / lock / language / source plus a
 *    disabled "View Git history" placeholder for slice E.
 *
 * A document of the Organization that applies to this Work opens at the same
 * address, read-only (`KbDocumentView`), as long as the Work has none of its
 * own there.
 *
 * 404 semantics: any non-404 backend error bubbles to the dashboard
 * error boundary; when neither document exists, Next's `not-found` renders.
 */
export default async function WorkKnowledgeBaseDocumentPage({ params }: Params) {
    const { id, path } = await params;
    const joined = decodeAddressPath(path);

    if (!joined) {
        notFound();
    }

    let mayEdit = false;
    let organizationId: string | null = null;
    try {
        const workResponse = await workAPI.get(id);
        if (!workResponse?.work) notFound();
        mayEdit = canEdit(workResponse.work.userRole);
        organizationId = workResponse.work.organizationId ?? null;
    } catch (error) {
        notFoundOrThrow(error);
    }

    const doc = await orNull(kbAPI.getDocument(id, joined));
    if (!doc) {
        const inherited = await findInheritedDocument(id, organizationId, joined);
        if (!inherited) notFound();
        return (
            <>
                <KbSearchPalette workId={id} />
                <WorkbenchShell
                    left={
                        // The key differs from the one below: after an override the
                        // same address shows the Work's own document, and the tree
                        // has to be asked for again.
                        <WorkbenchUploadCoordinator
                            key="inherited"
                            workId={id}
                            currentDocPath={inherited.path}
                            canCreateDocument={mayEdit}
                        />
                    }
                    center={
                        <KbDocumentView
                            doc={inherited}
                            isInherited
                            workId={id}
                            canOverride={mayEdit}
                            className="border-0 bg-transparent dark:bg-transparent"
                        />
                    }
                />
            </>
        );
    }

    // Slice D — when the doc was derived from a binary upload (a PDF,
    // image, etc.), fetch the upload row so we can dispatch to the
    // matching inline viewer. `KbDocumentDto` doesn't carry the MIME
    // type or byte size; both live on `KbUploadDto`. We swallow a
    // 404 here (orphaned `sourceUploadId`) and fall through to the
    // Markdown editor so the doc still loads in a degraded but
    // usable state.
    let upload: KbUploadDto | null = null;
    if (doc.sourceUploadId) {
        try {
            upload = await kbAPI.getUpload(id, doc.sourceUploadId);
        } catch (error) {
            if (isNotFound(error)) {
                upload = null;
            } else {
                throw error;
            }
        }
    }

    const bareMime = (upload?.mimeType ?? '').split(';')[0].trim().toLowerCase();
    const useInlineViewer =
        upload !== null &&
        bareMime.length > 0 &&
        bareMime !== 'text/markdown' &&
        bareMime !== 'text/plain';
    const isRecording = bareMime.startsWith('audio/') || bareMime.startsWith('video/');
    const showsTranscript = useInlineViewer && isRecording && doc.body.trim().length > 0;
    const downloadUrl = upload ? `/api/works/${id}/kb/uploads/${upload.id}/download` : undefined;

    return (
        <>
            <KbSearchPalette workId={id} />
            <WorkbenchShell
                left={
                    <WorkbenchUploadCoordinator
                        key="own"
                        workId={id}
                        currentDocPath={doc.path}
                        canCreateDocument={mayEdit}
                    />
                }
                center={
                    <div className="flex h-full flex-col">
                        {/* Memory upgrades M8 — renders only while the doc
                            is still `proposed`; completes the review
                            queue's "Edit & accept" flow in place. */}
                        <KbReviewBanner workId={id} document={doc} />
                        <KbDocumentHeader workId={id} document={doc} />
                        {useInlineViewer && upload ? (
                            <div className="flex-1 overflow-auto p-4">
                                <KbDocumentViewerSwitch
                                    workId={id}
                                    document={doc}
                                    mimeType={upload.mimeType}
                                    fileSize={upload.fileSize}
                                    filename={upload.originalFilename}
                                    downloadUrl={downloadUrl}
                                />
                                {showsTranscript && (
                                    <TiptapEditor
                                        workId={id}
                                        document={doc}
                                        initialBody={doc.body}
                                    />
                                )}
                            </div>
                        ) : (
                            <TiptapEditor workId={id} document={doc} initialBody={doc.body} />
                        )}
                    </div>
                }
                right={<KbMetadataPanel workId={id} document={doc} />}
            />
        </>
    );
}
