'use client'; // Hooks (useState/useTransition/useRouter/useWorkPermissions) — a client component.

import { useEffect, useState, useTransition } from 'react';
import { DeleteWorkDto, Work } from '@/lib/api/types-only';
import type { AppDeployTargetChoice } from '@ever-works/contracts';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { announceWorkGone } from '@/components/works/work-gone';
import { useRouter } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { deleteWork, getAppDeleteTarget, getAppDeletionPreview } from '@/app/actions/dashboard';
import type { AppDeletionPreviewEntry, AppDeletionPreviewResponse } from '@/lib/api/work';
import { ROUTES } from '@/lib/constants';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
    DialogClose,
} from '@/components/ui/dialog';
import { GenerateStatusType } from '@/lib/api/enums';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useWorkPermissions } from '../WorkDetailContext';
import { TriangleAlertIcon } from 'lucide-react';
import { getWorkCapabilities, isRepositoryWorkKind } from '@ever-works/contracts';

/** A sentence about a repository that stays needs longer than the four seconds of a plain toast. */
const KEPT_REPOSITORIES_TOAST_MS = 12_000;

type GeneratedRepositoryRole = 'data' | 'work' | 'website';

/**
 * `owner/name` made on this side, for an API that does not send `repositoryNames`: the recorded
 * repository, else the name after the slug.
 */
function generatedRepositoryFullName(
    work: Work,
    role: GeneratedRepositoryRole,
    nameAfterSlug: string,
): string {
    const recorded = work.sourceRepository?.relatedRepositories?.[role];
    const owner = recorded?.owner || work.owner;
    const name = recorded?.repo || nameAfterSlug;
    return owner ? `${owner}/${name}` : name;
}

/** What a box deletes, and the repository on GitHub by its full name. */
function RepositoryBoxDescription({ text, fullName }: { text: string; fullName: string }) {
    return (
        <>
            {text}
            <span className="mt-0.5 block font-mono text-text-secondary [overflow-wrap:anywhere] dark:text-text-secondary-dark">
                <bdi dir="ltr">{fullName}</bdi>
            </span>
        </>
    );
}

/**
 * The danger zone's delete dialog, per Work kind.
 *
 * APW-01 T39 adds the **App Work** surface (plan §5.2 `:747-750`, spec §6.5). Three
 * things make an App Work different, and all three are about NOT deleting something
 * the platform never created:
 *
 *   1. Its Work Repository (`relatedRepositories.website`, the only role
 *      `buildWorkData` writes) is a fork, a private copy, or the repository the member
 *      **linked** — never a repository the platform generated. The checkbox is offered
 *      only when this Work created it, and it demands the full name typed out
 *      (FR-38, ACC-NEG-07); a LINK is never deletable and says so instead (FR-37).
 *   2. Deleting it removes the App's cluster workloads, and **Also delete stored
 *      data** is a separate, independent choice that needs the Work's **slug** typed
 *      (FR-40a/FR-40b, Resolution R-15). It is offered only when the deploy target is
 *      not `none`. The target comes from the deletion preview; APW-06's
 *      `GET /api/works/:id/app-target` answers when the preview can't be read, and a
 *      `404` there (no runtime row yet) is `none`. When neither can be read the dialog
 *      says so, and while a removal runs the box shows the choice recorded with it.
 *   3. Neither field is ever sent speculatively: `delete_data_repository` goes only
 *      when the fork box is ticked AND the typed name matches, `delete_stored_data`
 *      only when the stored-data box is ticked AND the typed slug matches.
 *
 * Every other kind keeps the legacy three-checkbox dialog: the kind's provisioned
 * roles still decide which boxes exist (`WORK_KIND_CAPABILITIES`), one box covers the data and
 * the markdown repository when they are the same one, and the legacy
 * `delete_website_repository` / `delete_markdown_repository` flags are still what
 * they always were for them. Each box names its repository, and the API deletes it
 * only with the proof that this Work created it; the toast names the ones that stay.
 */
export function DeleteComponent({ work }: { work: Work }) {
    const permissions = useWorkPermissions();
    const t = useTranslations('dashboard.workDetail.settings');
    const answerOf = useAnswerOf();
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const [confirmationName, setConfirmationName] = useState('');
    const [deleteOptions, setDeleteOptions] = useState<DeleteWorkDto>({
        delete_data_repository: false,
        delete_markdown_repository: false,
        delete_website_repository: false,
    });

    // Which repositories this kind actually provisions. A checkbox for a
    // repository the platform never created is worse than misleading: for a
    // Repository Work the "data repository" IS the user's own code repo and
    // the API refuses to delete it, so none of the three is offered.
    const provisioned = getWorkCapabilities(work.kind).repos;
    const canDeleteDataRepository = provisioned.data && !isRepositoryWorkKind(work.kind);
    const offersRepositoryOptions =
        canDeleteDataRepository || provisioned.work || provisioned.website;
    const { repositoryNames } = work;
    const dataRepository =
        repositoryNames?.data ?? generatedRepositoryFullName(work, 'data', `${work.slug}-data`);
    const mainRepository =
        repositoryNames?.markdown ?? generatedRepositoryFullName(work, 'work', work.slug);
    const websiteRepository =
        repositoryNames?.website ??
        generatedRepositoryFullName(work, 'website', `${work.slug}-website`);
    // Ever Works Git storage keeps the data and the README in one repository. The API deletes it
    // for either flag, so it gets one box.
    const sameRepository = dataRepository.toLowerCase() === mainRepository.toLowerCase();
    const isOneRepository = canDeleteDataRepository && provisioned.work && sameRepository;
    const offersMarkdownBox = provisioned.work && !isOneRepository;
    const dataBox = {
        label: t('deleteDataRepository'),
        description: t('deleteDataRepositoryDescription'),
    };
    if (isOneRepository) {
        dataBox.label = t('deleteDataAndMarkdownRepository');
        dataBox.description = t('deleteDataAndMarkdownRepositoryDescription');
    }

    // ── APW-01 T39 — the App Work surface ────────────────────────────────────
    const isAppWork = (work.kind ?? '').trim().toLowerCase() === 'app';
    const appSource = work.sourceRepository;
    /** `link` · `fork` · `private-copy`, read exactly as `AppWorkCreateService` reads it. */
    const appRelation: 'link' | 'fork' | 'private-copy' =
        appSource?.type === 'app_fork'
            ? 'fork'
            : appSource?.type === 'app_private_copy'
              ? 'private-copy'
              : 'link';
    /** The Work Repository: the `website` role is the ONLY one an App Work records. */
    const appRepositoryOwner =
        appSource?.relatedRepositories?.website?.owner ?? appSource?.owner ?? work.owner ?? '';
    const appRepositoryRepo =
        appSource?.relatedRepositories?.website?.repo ?? appSource?.repo ?? work.slug;
    const appRepositoryFullName = `${appRepositoryOwner}/${appRepositoryRepo}`;
    /** Only a repository THIS Work created may be deleted from here (R-4, FR-38). */
    const appRepositoryIsOurs = appSource?.createdByThisWork === true;

    /** What the separate target read answered: `null` while it runs. */
    const [appTargetRead, setAppTargetRead] = useState<AppDeployTargetChoice | 'unreadable' | null>(
        null,
    );
    const [appForkChecked, setAppForkChecked] = useState(false);
    const [appForkTyped, setAppForkTyped] = useState('');
    const [appStoredDataChecked, setAppStoredDataChecked] = useState(false);
    const [appStoredDataTyped, setAppStoredDataTyped] = useState('');

    // The target is read once per opening: `getAppDeleteTarget` reports a `404` as `none`, which
    // hides the stored-data box rather than guessing a target.
    useEffect(() => {
        if (!showDeleteDialog || !isAppWork || appTargetRead !== null) {
            return;
        }
        let cancelled = false;
        const settle = (target: AppDeployTargetChoice | 'unreadable') => {
            if (!cancelled) {
                setAppTargetRead(target);
            }
        };
        getAppDeleteTarget(work.id)
            .then((result) => {
                if (!result.success) {
                    settle('unreadable');
                    return;
                }
                settle(result.target ?? 'none');
            })
            // The request itself broke off (no connection): the same as an unreadable answer.
            .catch(() => settle('unreadable'));
        return () => {
            cancelled = true;
        };
    }, [showDeleteDialog, isAppWork, appTargetRead, work.id]);

    // APW-06 T59 (lane aw-safety, 2026-10-26) — what deleting removes, keeps and (with stored
    // data) destroys, read once per opening for an App Work. `undefined` = loading,
    // `null` = the read failed (the dialog says so rather than listing nothing).
    const [appPreview, setAppPreview] = useState<AppDeletionPreviewResponse | null | undefined>(
        undefined,
    );
    useEffect(() => {
        if (!showDeleteDialog || !isAppWork || appPreview !== undefined) {
            return;
        }
        let cancelled = false;
        const settle = (preview: AppDeletionPreviewResponse | null) => {
            if (!cancelled) {
                setAppPreview(preview);
            }
        };
        getAppDeletionPreview(work.id)
            .then((result) => settle((result.success && result.preview) || null))
            .catch(() => settle(null));
        return () => {
            cancelled = true;
        };
    }, [showDeleteDialog, isAppWork, appPreview, work.id]);

    /** A preview that could not read the runtime state answers `none` without knowing it. */
    const previewKnowsTarget = Boolean(appPreview && !appPreview.stateUnreadable);
    const appTarget = previewKnowsTarget ? appPreview?.target : appTargetRead;
    /** Until the preview settles, a running removal and its recorded choice are not known. */
    const previewSettled = isAppWork && appPreview !== undefined;
    const appOffersStoredData =
        previewSettled && (appTarget === 'ever-works-apps' || appTarget === 'your-cluster');
    const appTargetUnreadable = previewSettled && appTarget === 'unreadable';
    let appTargetLabel = t('deleteAppTargetNone');
    if (appTarget === 'ever-works-apps') appTargetLabel = t('deleteAppTargetEverWorksApps');
    if (appTarget === 'your-cluster') appTargetLabel = t('deleteAppTargetYourCluster');

    /** The choice made when the running removal started; the server keeps it on every repeat. */
    const recordedStoredData = appPreview?.deleting ? appPreview.deleteStoredData : undefined;
    const storedDataIsRecorded = typeof recordedStoredData === 'boolean';

    // The fork/copy box is offered only for a repository this Work created; a link
    // says so instead, and an adopted fork is not the platform's to delete at all.
    const appOffersForkBox = isAppWork && appRepositoryIsOurs && appRelation !== 'link';
    const appForkSatisfied = appForkChecked && appForkTyped.trim() === appRepositoryFullName;
    const appStoredDataSatisfied =
        !storedDataIsRecorded &&
        appStoredDataChecked &&
        appStoredDataTyped.trim() === (work.slug ?? '');
    const appStoredDataIsDestroyed = appStoredDataSatisfied || recordedStoredData === true;

    // Only owners can delete works
    if (!permissions.canDelete) {
        return null;
    }

    const handleOpenDialog = () => {
        // A removal may have started since the last opening, and a failed read gets a new try.
        setAppPreview(undefined);
        setAppTargetRead(null);
        setShowDeleteDialog(true);
    };

    const handleCloseDialog = () => {
        setShowDeleteDialog(false);
        setConfirmationName('');
        setAppForkChecked(false);
        setAppForkTyped('');
        setAppStoredDataChecked(false);
        setAppStoredDataTyped('');
        setAppPreview(undefined);
        setDeleteOptions({
            delete_data_repository: false,
            delete_markdown_repository: false,
            delete_website_repository: false,
        });
    };

    const handleDelete = async () => {
        if (confirmationName !== work.name) {
            toast.error(t('deleteNameMismatch'));
            return;
        }

        // APW-01 T39: an App Work sends ONLY what was explicitly confirmed. An
        // unticked box (or a box whose typed confirmation does not match) sends
        // nothing at all — never a `false`, and never a guess.
        const payload: DeleteWorkDto = isAppWork
            ? {
                  ...(appForkSatisfied ? { delete_data_repository: true } : {}),
                  ...(appStoredDataSatisfied
                      ? { delete_stored_data: true, confirm_slug: appStoredDataTyped.trim() }
                      : {}),
              }
            : deleteOptions;

        startTransition(async () => {
            const result = await answerOf(deleteWork(work.id, payload));

            if (result.success) {
                const message = result.message || t('deleteSuccess');
                if (result.keptRepositoriesNote) {
                    toast.success(message, {
                        description: result.keptRepositoriesNote,
                        duration: KEPT_REPOSITORIES_TOAST_MS,
                    });
                } else {
                    toast.success(message);
                }
                // A Work whose app is still being removed can be opened until that is done.
                if (!result.deleting) announceWorkGone(work.id);
                router.push(ROUTES.DASHBOARD_WORKS);
            } else {
                toast.error(result.error || t('deleteFailed'));
            }
        });
    };

    // A running Deployment makes the server refuse the delete (`409 app_deploy_in_progress`), so
    // the button says so up front instead of letting the member type the name for nothing.
    const appDeployInProgress = isAppWork && appPreview?.deployInProgress === true;
    const isDeleteDisabled = confirmationName !== work.name || isPending || appDeployInProgress;
    const entryLabel = (entry: AppDeletionPreviewEntry): string => {
        if (entry.kind === 'Component' && entry.name) {
            return t('deleteAppPreviewComponent', { name: entry.name });
        }
        if (entry.kind === 'DnsRecord') {
            return t('deleteAppPreviewManagedDns');
        }
        const base = entry.label ? `${entry.label} (${entry.kind})` : (entry.name ?? entry.kind);
        return typeof entry.sizeGiB === 'number'
            ? `${base} - ${t('deleteAppPreviewSize', { size: entry.sizeGiB })}`
            : base;
    };
    const isGenerating = work.generateStatus?.status === GenerateStatusType.GENERATING;

    return (
        <>
            {/* Danger zone card */}
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 overflow-hidden">
                <div className="flex items-center gap-2.5 px-5 py-3.5 bg-red-50 dark:bg-red-950/20 border-b border-red-200 dark:border-red-900/60">
                    <TriangleAlertIcon className="size-4 text-red-500 dark:text-red-400 shrink-0" />
                    <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
                        {t('dangerZone')}
                    </h3>
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4 bg-white dark:bg-surface-dark">
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('deleteWarning')}
                    </p>
                    <Button
                        onClick={handleOpenDialog}
                        variant="danger"
                        size="sm"
                        title={isGenerating ? t('cantDeleteWhileGenerating') : undefined}
                        disabled={isPending || isGenerating}
                        className="shrink-0"
                    >
                        {t('deleteButton')}
                    </Button>
                </div>
            </div>

            {/* Confirm dialog */}
            <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
                <DialogContent className="max-w-lg">
                    <DialogClose onClose={handleCloseDialog} />
                    <DialogHeader>
                        <div className="flex items-center gap-3 mb-1">
                            <span className="flex items-center justify-center size-9 rounded-full bg-red-100 dark:bg-red-950/50 shrink-0">
                                <TriangleAlertIcon className="size-4 text-red-600 dark:text-red-400" />
                            </span>
                            <DialogTitle className="text-base font-semibold text-text dark:text-text-dark">
                                {t('deleteConfirm')}
                            </DialogTitle>
                        </div>
                        <DialogDescription className="text-sm text-text-secondary dark:text-text-secondary-dark">
                            {t('deleteConfirmDetail')}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                        {/* APW-01 T39 (R-15) — what happens to the running app. Shown
                            only when the Work actually deploys somewhere: with target
                            `none` (including APW-06's not-yet-mounted route) there is
                            nothing running and nothing stored to decide about. A running
                            removal has its own line, with the choice already made. */}
                        {appTargetUnreadable && (
                            <p
                                role="status"
                                className="rounded-lg border border-amber-300 bg-amber-50/60 px-4 py-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-900/10 dark:text-amber-200"
                                data-testid="app-delete-target-unreadable"
                            >
                                {t('deleteAppTargetUnreadable')}
                            </p>
                        )}
                        {appOffersStoredData && !storedDataIsRecorded && (
                            <p className="rounded-lg border border-card-border dark:border-border-secondary-dark px-4 py-3 text-xs text-text-secondary dark:text-text-secondary-dark">
                                {t('deleteAppWorkloadsNote', { target: appTargetLabel })}
                            </p>
                        )}

                        {/* APW-06 T59 (lane aw-safety) — what the delete will do to the
                            running App, from `GET /api/works/:id/app-deletion-preview`. */}
                        {isAppWork && (
                            <div
                                className="rounded-lg border border-card-border dark:border-border-secondary-dark px-4 py-3 space-y-3 text-xs text-text-secondary dark:text-text-secondary-dark"
                                data-testid="app-delete-preview"
                                aria-live="polite"
                            >
                                <p className="font-semibold uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                                    {t('deleteAppPreviewTitle')}
                                </p>
                                {appPreview === undefined && <p>{t('deleteAppPreviewLoading')}</p>}
                                {appPreview === null && <p>{t('deleteAppPreviewUnavailable')}</p>}
                                {appPreview && appPreview.deployInProgress && (
                                    <p
                                        role="alert"
                                        className="text-red-700 dark:text-red-300"
                                        data-testid="app-delete-preview-deploying"
                                    >
                                        {t('deleteAppPreviewDeployInProgress')}
                                    </p>
                                )}
                                {appPreview && appPreview.deleting && (
                                    <p data-testid="app-delete-preview-deleting">
                                        {t('deleteAppPreviewDeleting')}
                                    </p>
                                )}
                                {appPreview && appPreview.stateUnreadable && (
                                    <p>{t('deleteAppPreviewUnavailable')}</p>
                                )}
                                {appPreview &&
                                    !appPreview.stateUnreadable &&
                                    !appPreview.deployed && (
                                        <p>{t('deleteAppPreviewNothingDeployed')}</p>
                                    )}
                                {appPreview && appPreview.removes.length > 0 && (
                                    <div>
                                        <p className="font-medium text-text dark:text-text-dark">
                                            {t('deleteAppPreviewRemoves', {
                                                target: appTargetLabel,
                                            })}
                                        </p>
                                        <ul
                                            className="list-disc ps-5"
                                            data-testid="app-delete-preview-removes"
                                        >
                                            {appPreview.removes.map((entry, index) => (
                                                <li
                                                    key={`r-${entry.kind}-${entry.name ?? entry.label ?? index}`}
                                                >
                                                    {entryLabel(entry)}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                                {appPreview && appPreview.keeps.length > 0 && (
                                    <div>
                                        <p className="font-medium text-text dark:text-text-dark">
                                            {appStoredDataIsDestroyed
                                                ? t('deleteAppPreviewDestroysWithData')
                                                : t('deleteAppPreviewKeeps')}
                                        </p>
                                        <ul
                                            className="list-disc ps-5"
                                            data-testid="app-delete-preview-keeps"
                                        >
                                            {(appStoredDataIsDestroyed
                                                ? appPreview.destroysWithData
                                                : appPreview.keeps
                                            ).map((entry, index) => (
                                                <li
                                                    key={`k-${entry.kind}-${entry.name ?? entry.label ?? index}`}
                                                >
                                                    {entryLabel(entry)}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* APW-01 T39 — the App Work's own delete surface. */}
                        {isAppWork && (
                            <div className="rounded-lg border border-card-border dark:border-border-secondary-dark divide-y divide-card-border dark:divide-card-border-dark">
                                <div className="px-4 py-3">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                                        {t('deleteOptions')}
                                    </p>
                                </div>

                                {appRelation === 'link' && (
                                    <div className="px-4 py-3">
                                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                                            {t('deleteAppLinkNote', {
                                                fullName: appRepositoryFullName,
                                            })}
                                        </p>
                                    </div>
                                )}

                                {!appRepositoryIsOurs && appRelation !== 'link' && (
                                    <div className="px-4 py-3">
                                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                                            {t('deleteAppRepositoryNotOurs', {
                                                fullName: appRepositoryFullName,
                                            })}
                                        </p>
                                    </div>
                                )}

                                {appOffersForkBox && (
                                    <div className="space-y-3 px-4 py-3">
                                        <Checkbox
                                            checked={appForkChecked}
                                            onChange={(e) => setAppForkChecked(e.target.checked)}
                                            label={t(
                                                appRelation === 'private-copy'
                                                    ? 'deleteAppPrivateCopy'
                                                    : 'deleteAppFork',
                                                { fullName: appRepositoryFullName },
                                            )}
                                            description={t('deleteAppForkHelper')}
                                            variant="form"
                                        />
                                        {appForkChecked && (
                                            <div className="space-y-2">
                                                <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                                    {t('deleteAppForkTypeToConfirm', {
                                                        fullName: appRepositoryFullName,
                                                    })}
                                                </p>
                                                <Input
                                                    type="text"
                                                    value={appForkTyped}
                                                    onChange={(e) =>
                                                        setAppForkTyped(e.target.value)
                                                    }
                                                    placeholder={appRepositoryFullName}
                                                    variant="form"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}

                                {appOffersStoredData && storedDataIsRecorded && (
                                    <div className="space-y-2 px-4 py-3">
                                        <Checkbox
                                            checked={recordedStoredData === true}
                                            readOnly
                                            disabled
                                            label={t('deleteAppStoredData')}
                                            description={t('deleteAppStoredDataHelper')}
                                            variant="form"
                                        />
                                        <p
                                            className="text-xs text-text-secondary dark:text-text-secondary-dark"
                                            data-testid="app-delete-stored-data-recorded"
                                        >
                                            {recordedStoredData
                                                ? t('deleteAppStoredDataRecordedDelete')
                                                : t('deleteAppStoredDataRecordedKeep')}
                                        </p>
                                    </div>
                                )}

                                {appOffersStoredData && !storedDataIsRecorded && (
                                    <div className="space-y-3 px-4 py-3">
                                        <Checkbox
                                            checked={appStoredDataChecked}
                                            onChange={(e) =>
                                                setAppStoredDataChecked(e.target.checked)
                                            }
                                            label={t('deleteAppStoredData')}
                                            description={t('deleteAppStoredDataHelper')}
                                            variant="form"
                                        />
                                        {appStoredDataChecked && (
                                            <div className="space-y-2">
                                                <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                                    {t('deleteAppStoredDataTypeToConfirm', {
                                                        slug: work.slug,
                                                    })}
                                                </p>
                                                <Input
                                                    type="text"
                                                    value={appStoredDataTyped}
                                                    onChange={(e) =>
                                                        setAppStoredDataTyped(e.target.value)
                                                    }
                                                    placeholder={work.slug}
                                                    variant="form"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Repository options — only the roles this kind provisions.
                            An App Work's repository is the box above, never the
                            generated-roles one. */}
                        {!isAppWork && offersRepositoryOptions && (
                            <div className="rounded-lg border border-card-border dark:border-border-secondary-dark divide-y divide-card-border dark:divide-card-border-dark">
                                <div className="px-4 py-3">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                                        {t('deleteOptions')}
                                    </p>
                                </div>
                                {canDeleteDataRepository && (
                                    <div className="px-4 py-3">
                                        <Checkbox
                                            checked={deleteOptions.delete_data_repository || false}
                                            onChange={(e) =>
                                                setDeleteOptions((current) => ({
                                                    ...current,
                                                    delete_data_repository: e.target.checked,
                                                }))
                                            }
                                            label={dataBox.label}
                                            description={
                                                <RepositoryBoxDescription
                                                    text={dataBox.description}
                                                    fullName={dataRepository}
                                                />
                                            }
                                            variant="form"
                                        />
                                    </div>
                                )}
                                {offersMarkdownBox && (
                                    <div className="px-4 py-3">
                                        <Checkbox
                                            checked={
                                                deleteOptions.delete_markdown_repository || false
                                            }
                                            onChange={(e) =>
                                                setDeleteOptions((current) => ({
                                                    ...current,
                                                    delete_markdown_repository: e.target.checked,
                                                }))
                                            }
                                            label={t('deleteMarkdownRepository')}
                                            description={
                                                <RepositoryBoxDescription
                                                    text={t('deleteMarkdownRepositoryDescription')}
                                                    fullName={mainRepository}
                                                />
                                            }
                                            variant="form"
                                        />
                                    </div>
                                )}
                                {provisioned.website && (
                                    <div className="px-4 py-3">
                                        <Checkbox
                                            checked={
                                                deleteOptions.delete_website_repository || false
                                            }
                                            onChange={(e) =>
                                                setDeleteOptions((current) => ({
                                                    ...current,
                                                    delete_website_repository: e.target.checked,
                                                }))
                                            }
                                            label={t('deleteWebsiteRepository')}
                                            description={
                                                <RepositoryBoxDescription
                                                    text={t('deleteWebsiteRepositoryDescription')}
                                                    fullName={websiteRepository}
                                                />
                                            }
                                            variant="form"
                                        />
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Name confirmation */}
                        <div className="space-y-2">
                            <p className="text-sm font-medium text-text dark:text-text-dark">
                                {t('confirmWorkName')}
                            </p>
                            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                {t('confirmWorkNameDescription', { name: work.name })}
                            </p>
                            <Input
                                type="text"
                                value={confirmationName}
                                onChange={(e) => setConfirmationName(e.target.value)}
                                placeholder={work.name}
                                variant="form"
                            />
                        </div>
                    </div>

                    <DialogFooter>
                        <Button
                            onClick={handleCloseDialog}
                            disabled={isPending}
                            variant="secondary"
                            size="sm"
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            onClick={handleDelete}
                            disabled={isDeleteDisabled}
                            loading={isPending}
                            variant="danger"
                            size="sm"
                        >
                            {t('deleteConfirmButton')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
