import type { Metadata } from 'next';
import { HelpLink } from '@/components/help/HelpLink';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { workAPI } from '@/lib/api';
import { kbAPI } from '@/lib/api/kb';
import { canEdit } from '@/lib/permissions';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { WorkbenchShell } from '@/components/kb/workbench/WorkbenchShell';
import { WorkbenchUploadCoordinator } from '@/components/kb/workbench/WorkbenchUploadCoordinator';
import { KbSearchPalette } from '@/components/kb/workbench/KbSearchPalette';
import { KbStarterCards } from '@/components/kb/workbench/KbStarterCards';
import { KbCompanyDocumentsSettings } from '@/components/kb/workbench/KbCompanyDocumentsSettings';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.workDetail.kb');
    return { title: t('workbench.metaTitle') };
}

type Params = { params: Promise<{ id: string; locale: string }> };

/** `null` when it could not be loaded: the page says so there and works without it. */
async function loadCompanyDocumentsChoice(workId: string) {
    return kbAPI.getInheritance(workId).catch((error: unknown) => {
        console.error('[kb-workbench] failed to load the choice about company documents:', error);
        return null;
    });
}

/** A Viewer reads documents and adds none, so nothing here tells them to drag a file. */
function viewerHint(hasNoDocuments: boolean) {
    if (hasNoDocuments) return 'workbench.forViewers.empty';
    return 'workbench.forViewers.select';
}

/**
 * EW-641 slice A — KB workbench index page (no document selected).
 *
 * Server component. Validates Work access via `workAPI.get(id)` and
 * pre-fetches the per-Work doc list server-side so the initial render
 * is "real" even though the workbench tree panel re-fetches the same
 * list client-side for the tab toggle (KB / Originals). When no doc
 * is selected the center pane shows a friendly empty-state — the
 * tree-pane on the left is the operator's entry point for navigating
 * into a specific document. A Work without any document offers starter
 * cards there instead, to people who may edit it.
 *
 * The right (AI) panel slot is intentionally left empty here; slice
 * B fills it in.
 */
export default async function WorkKnowledgeBasePage({ params }: Params) {
    const { id } = await params;
    const t = await getTranslations('dashboard.workDetail.kb');

    let mayEdit = false;
    let hasOrganization = false;
    try {
        const workResponse = await workAPI.get(id);
        if (!workResponse?.work) notFound();
        mayEdit = canEdit(workResponse.work.userRole);
        hasOrganization = Boolean(workResponse.work.organizationId);
    } catch (error) {
        notFoundOrThrow(error);
    }

    // Pre-warm the doc list server-side (cheap — the tree panel will
    // refetch client-side because it owns the KB/Originals tab state).
    const documentList = kbAPI.listDocuments(id, { limit: 200 }).catch((error) => {
        console.error('[kb-workbench] failed to pre-fetch KB documents:', error);
        return null;
    });
    const [documents, companyDocuments] = await Promise.all([
        documentList,
        hasOrganization ? loadCompanyDocumentsChoice(id) : null,
    ]);
    // A list that failed to load is unknown, so it is not called empty.
    const hasNoDocuments = documents?.total === 0;
    const showStarters = hasNoDocuments && mayEdit;
    const companyDocumentsKey = Object.values(companyDocuments?.modes ?? {}).join('-');
    const hint = mayEdit ? 'workbench.empty' : viewerHint(hasNoDocuments);

    return (
        <>
            <KbSearchPalette workId={id} />
            <WorkbenchShell
                left={
                    <WorkbenchUploadCoordinator
                        workId={id}
                        canCreateDocument={mayEdit}
                        companyDocumentsKey={companyDocumentsKey}
                    />
                }
                center={
                    <div
                        data-testid="kb-workbench-empty"
                        className="flex flex-1 items-center justify-center p-8 text-center text-sm text-text-muted dark:text-text-secondary-dark/80"
                    >
                        <div className="flex w-full flex-col items-center gap-3">
                            {showStarters ? <KbStarterCards workId={id} /> : null}
                            <p className="max-w-md">{t(hint)}</p>
                            <HelpLink
                                target="knowledge-base#ingest-drop-a-file-get-usable-knowledge"
                                variant="emptyState"
                            />
                        </div>
                    </div>
                }
            />
            {hasOrganization ? (
                <KbCompanyDocumentsSettings
                    workId={id}
                    settings={companyDocuments}
                    mayEdit={mayEdit}
                />
            ) : null}
        </>
    );
}
