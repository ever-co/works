'use client';

import { useState, useTransition, useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { TextArrow } from '@/components/ui/text-arrow';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Upload, AlertTriangle, Check, X, FileJson, FolderGit2 } from 'lucide-react';
import { applyPull } from '@/app/actions/account-transfer';
// Route handlers, not server actions: Next caps a server action body at 1 MB,
// so an export over 1 MB could not be imported back.
import { applyAccountImport, previewAccountImport } from '@/lib/account/account-import.client';
import { anyImportSkipped, importPreviewCounts } from '@/lib/account/import-preview-counts';
import { importRepositoryForecast } from '@/lib/account/import-repository-forecast';
import { resolutionsToSend, slugsCreatedAsIs } from '@/lib/account/import-renames';
import { importResultCounts } from '@/lib/account/import-result-counts';
import { importOutcome, type ImportOutcome } from '@/lib/account/import-result-outcome';
import type {
    AccountExportPayload,
    ImportPreview,
    ConflictResolution,
    ImportConflict,
    ImportResult,
} from '@/lib/api/account-transfer.types';
import { ImportRenameField } from './ImportRenameField';
import { useImportRenames } from './use-import-renames';

interface ImportFlowProps {
    onClose: () => void;
    initialPreview?: ImportPreview;
    isPullMode?: boolean;
}

type ImportStep = 'upload' | 'preview' | 'result';

const NO_SLUGS: ReadonlySet<string> = new Set();

export function ImportFlow({ onClose, initialPreview, isPullMode }: ImportFlowProps) {
    const t = useTranslations('dashboard.settings.data.import');
    const [step, setStep] = useState<ImportStep>(initialPreview ? 'preview' : 'upload');
    const [payload, setPayload] = useState<AccountExportPayload | null>(null);
    const [preview, setPreview] = useState<ImportPreview | null>(initialPreview || null);
    const [result, setResult] = useState<ImportResult | null>(null);
    const [resolutions, setResolutions] = useState<Map<string, ConflictResolution>>(() => {
        const map = new Map<string, ConflictResolution>();
        if (initialPreview) {
            for (const conflict of initialPreview.conflicts) {
                map.set(conflict.slug, { slug: conflict.slug, strategy: 'skip' });
            }
        }
        return map;
    });
    const [isPending, startTransition] = useTransition();
    const [dragOver, setDragOver] = useState(false);
    // No answer came back for this file's import: it may still be running on the server.
    const [applyUnanswered, setApplyUnanswered] = useState(false);
    const createdAsIs = useMemo(() => {
        if (!preview) return NO_SLUGS;
        return slugsCreatedAsIs(preview, payload);
    }, [preview, payload]);
    const { names, renameOf, setName, isBlocked, needsOtherName } = useImportRenames(
        resolutions,
        createdAsIs,
    );
    const otherNameId = useId();
    const resultHeading = useRef<HTMLHeadingElement>(null);

    // A long list of slug conflicts leaves the page scrolled below the result, which is short.
    useEffect(() => {
        if (step !== 'result') return;
        resultHeading.current?.scrollIntoView?.({ block: 'center' });
        resultHeading.current?.focus({ preventScroll: true });
    }, [step]);

    const handleFile = useCallback(
        (file: File) => {
            if (!file.name.endsWith('.json')) {
                toast.error(t('invalidFileType'));
                return;
            }

            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = JSON.parse(e.target?.result as string) as AccountExportPayload;
                    setPayload(data);
                    setApplyUnanswered(false);

                    startTransition(async () => {
                        try {
                            const result = await previewAccountImport(data);
                            if (!result.success || !result.data) {
                                toast.error(result.error || t('previewError'));
                                return;
                            }
                            setPreview(result.data);
                            setStep('preview');

                            const initialResolutions = new Map<string, ConflictResolution>();
                            for (const conflict of result.data.conflicts) {
                                initialResolutions.set(conflict.slug, {
                                    slug: conflict.slug,
                                    strategy: 'skip',
                                });
                            }
                            setResolutions(initialResolutions);
                        } catch {
                            toast.error(t('previewError'));
                        }
                    });
                } catch {
                    toast.error(t('invalidJson'));
                }
            };
            reader.readAsText(file);
        },
        [t, startTransition],
    );

    const handleDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files[0];
            if (file) handleFile(file);
        },
        [handleFile],
    );

    const handleApply = () => {
        startTransition(async () => {
            try {
                const resolutionsList = resolutionsToSend(resolutions.values(), names);
                let importResult: ImportResult | null;

                if (isPullMode) {
                    const res = await applyPull(resolutionsList);
                    importResult = res.success ? res.data : null;
                    if (!res.success) {
                        toast.error(res.error || t('importError'));
                        return;
                    }
                } else if (payload) {
                    const res = await applyAccountImport(payload, resolutionsList);
                    importResult = res.success ? res.data : null;
                    if (!res.success && res.unanswered) {
                        setApplyUnanswered(true);
                        toast.error(t('applyUnanswered'));
                        return;
                    }
                    if (!res.success) {
                        toast.error(res.error || t('importError'));
                        return;
                    }
                } else {
                    return;
                }

                if (importResult) {
                    setResult(importResult);
                    setStep('result');
                    showOutcomeToast(importOutcome(importResult), {
                        success: t('importSuccess'),
                        partial: t('resultPartial'),
                        failed: t('importFailed'),
                    });
                }
            } catch {
                toast.error(t('importError'));
            }
        });
    };

    const updateResolution = (slug: string, strategy: 'skip' | 'overwrite' | 'rename') => {
        setResolutions((prev) => {
            const next = new Map(prev);
            next.set(slug, { slug, strategy });
            return next;
        });
    };

    // Upload step
    if (step === 'upload') {
        return (
            <div className="space-y-4">
                <div
                    onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-xl p-10 text-center transition-all duration-200 ${
                        dragOver
                            ? 'border-primary bg-primary/5 scale-[1.01]'
                            : 'border-border dark:border-border-dark hover:border-border/70 dark:hover:border-border-dark/70'
                    }`}
                >
                    <div
                        className={`w-14 h-14 mx-auto mb-4 rounded-2xl flex items-center justify-center border transition-all duration-200 ${
                            dragOver
                                ? 'bg-primary/10 border-primary/20'
                                : 'bg-surface-secondary dark:bg-surface-secondary-dark border-border/50 dark:border-border-dark/50'
                        }`}
                    >
                        <FileJson
                            className={`w-7 h-7 stroke-1 transition-colors duration-200 ${
                                dragOver
                                    ? 'text-primary'
                                    : 'text-text-muted dark:text-text-muted-dark'
                            }`}
                        />
                    </div>
                    <p className="text-sm font-medium text-text dark:text-text-dark mb-1">
                        {t('dropzone')}
                    </p>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark mb-5">.json</p>
                    <label className="cursor-pointer">
                        <input
                            type="file"
                            accept=".json"
                            className="hidden"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleFile(file);
                            }}
                        />
                        <span className="inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-150 px-4 h-9 text-sm bg-surface-secondary dark:bg-surface-secondary-dark hover:bg-surface-tertiary dark:hover:bg-white/10 hover:shadow-sm active:scale-[0.97] border border-border dark:border-border-dark text-text dark:text-text-dark">
                            <Upload className="w-3 h-3" />
                            {isPending ? t('analyzing') : t('selectFile')}
                        </span>
                    </label>
                </div>
                <Button
                    variant="ghost"
                    onClick={onClose}
                    size="sm"
                    className="h-8 px-3 text-xs text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark active:scale-[0.97] transition-all duration-150"
                >
                    {t('cancel')}
                </Button>
            </div>
        );
    }

    // Preview step
    if (step === 'preview' && preview) {
        const fileCounts = importPreviewCounts(preview);
        const someSkipped = anyImportSkipped(fileCounts);
        const forecast = importRepositoryForecast(preview, resolutions);
        const contentWaitsForAccount = forecast.worksWithoutGitAccount > 0;
        return (
            <div className="space-y-5">
                {!preview.valid ? (
                    <div className="p-5 rounded-xl bg-destructive/10 border border-destructive/20">
                        <h3 className="font-medium text-destructive mb-2">
                            {t('validationErrors')}
                        </h3>
                        <ul className="list-disc list-inside text-sm space-y-1.5">
                            {preview.errors.map((err, i) => (
                                <li key={i}>
                                    <span dir="auto">{err}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : (
                    <>
                        {/* Summary */}
                        <div className="rounded-xl border border-border/50 dark:border-border-dark/50 overflow-hidden">
                            <div className="px-4 py-3 border-b border-border/40 dark:border-border-dark/40 bg-surface-secondary dark:bg-surface-secondary-dark">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted dark:text-text-muted-dark">
                                    {t('summary')}
                                </h3>
                            </div>
                            <div className="divide-y divide-border/30 dark:divide-border-dark/30">
                                <div className="px-4 py-2.5 flex items-center justify-between text-sm">
                                    <span className="text-text-muted dark:text-text-muted-dark">
                                        {t('works')}
                                    </span>
                                    <span className="font-semibold text-text dark:text-text-dark tabular-nums">
                                        {preview.workCount}
                                    </span>
                                </div>
                                <div className="px-4 py-2.5 flex items-center justify-between text-sm">
                                    <span className="text-text-muted dark:text-text-muted-dark">
                                        {t('items')}
                                    </span>
                                    <span className="font-semibold text-text dark:text-text-dark tabular-nums">
                                        {preview.totalItemCount}
                                    </span>
                                </div>
                                <div className="px-4 py-2.5 flex items-center justify-between text-sm">
                                    <span className="text-text-muted dark:text-text-muted-dark">
                                        {t('userPlugins')}
                                    </span>
                                    <span className="font-semibold text-text dark:text-text-dark tabular-nums">
                                        {preview.userPluginCount}
                                    </span>
                                </div>
                                {fileCounts.map(({ key, count, skipped }) => (
                                    <div
                                        key={key}
                                        className="px-4 py-2.5 flex flex-wrap items-center justify-between text-sm"
                                    >
                                        <span className="text-text-muted dark:text-text-muted-dark">
                                            {t(key)}
                                        </span>
                                        <span className="font-semibold text-text dark:text-text-dark tabular-nums">
                                            {count}
                                        </span>
                                        {skipped !== undefined && (
                                            <span className="basis-full mt-0.5 text-xs text-text-muted dark:text-text-muted-dark">
                                                {t('willBeSkipped', { count: skipped })}
                                            </span>
                                        )}
                                    </div>
                                ))}
                                <div className="px-4 py-2.5 flex items-center justify-between text-sm">
                                    <span className="text-text-muted dark:text-text-muted-dark">
                                        {t('version')}
                                    </span>
                                    <code className="text-xs font-mono text-text dark:text-text-dark bg-surface-secondary dark:bg-surface-secondary-dark px-1.5 py-0.5 rounded border border-border/40 dark:border-border-dark/40">
                                        {preview.version}
                                    </code>
                                </div>
                            </div>
                        </div>

                        {someSkipped && (
                            <p className="-mt-2 px-1 text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                                {t('skippedReason')}
                            </p>
                        )}

                        {/* Missing plugins warning */}
                        {preview.missingPlugins.length > 0 && (
                            <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/20">
                                <div className="flex items-center gap-2 mb-1.5">
                                    <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
                                    <span className="text-sm font-medium">
                                        {t('missingPlugins')}
                                    </span>
                                </div>
                                <p className="text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                                    {preview.missingPlugins.join(', ')}
                                </p>
                            </div>
                        )}

                        {/* Conflicts */}
                        {preview.conflicts.length > 0 && (
                            <div className="space-y-2.5">
                                <h3 className="font-medium text-sm text-text dark:text-text-dark">
                                    {t('conflicts')}
                                </h3>
                                {preview.conflicts.map((conflict) => (
                                    <div
                                        key={conflict.slug}
                                        className="rounded-xl border border-border dark:border-border-dark overflow-hidden"
                                    >
                                        <div className="px-4 py-3 border-b border-border/40 dark:border-border-dark/40 bg-surface-secondary dark:bg-surface-secondary-dark">
                                            <code className="text-xs font-mono text-text dark:text-text-dark">
                                                {conflict.slug}
                                            </code>
                                            <p className="text-xs text-text-muted dark:text-text-muted-dark mt-0.5 leading-relaxed">
                                                {t('existingWork')}: &quot;
                                                <bdi>{conflict.existingName}</bdi>&quot;{' '}
                                                <TextArrow /> &quot;
                                                <bdi>{conflict.incomingName}</bdi>&quot;
                                            </p>
                                        </div>
                                        <div className="px-4 py-3">
                                            <select
                                                value={
                                                    resolutions.get(conflict.slug)?.strategy ||
                                                    'skip'
                                                }
                                                onChange={(e) =>
                                                    updateResolution(
                                                        conflict.slug,
                                                        e.target.value as
                                                            'skip' | 'overwrite' | 'rename',
                                                    )
                                                }
                                                className="max-w-full text-sm rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark px-2.5 py-1.5 transition-colors duration-150"
                                            >
                                                <option value="skip">{t('strategySkip')}</option>
                                                {!conflict.notOverwritable && (
                                                    <option value="overwrite">
                                                        {t('strategyOverwrite')}
                                                    </option>
                                                )}
                                                <option value="rename">
                                                    {t('strategyRename')}
                                                </option>
                                            </select>
                                            {conflict.notOverwritable && (
                                                <p className="mt-2 text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                                                    {t(
                                                        NOT_OVERWRITABLE_TEXTS[
                                                            conflict.notOverwritable
                                                        ],
                                                    )}
                                                </p>
                                            )}
                                            <ImportRenameField
                                                rename={renameOf(conflict.slug)}
                                                isDisabled={isPending}
                                                onChange={(name) => setName(conflict.slug, name)}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Secrets notice */}
                        {/* Masked secrets warning — user needs to replace placeholders */}
                        {preview.hasMaskedSecrets && (
                            <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/20 text-sm flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
                                <span className="leading-relaxed">{t('maskedSecretsWarning')}</span>
                            </div>
                        )}

                        {preview.includesSecrets && !preview.hasMaskedSecrets && (
                            <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/20 text-sm flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
                                <span className="leading-relaxed">{t('secretsIncluded')}</span>
                            </div>
                        )}

                        {forecast.repositories.map(({ account, count }) => (
                            <div
                                key={account}
                                className="p-3.5 rounded-xl bg-surface-secondary dark:bg-surface-secondary-dark border border-border dark:border-border-dark text-sm flex items-start gap-2"
                            >
                                <FolderGit2 className="w-4 h-4 mt-0.5 shrink-0 text-text-muted dark:text-text-muted-dark" />
                                <span className="leading-relaxed">
                                    {t('repositoriesWillBeCreated', { count, account })}
                                </span>
                            </div>
                        ))}

                        {contentWaitsForAccount && (
                            <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/20 text-sm flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
                                <span className="leading-relaxed">
                                    {t('contentWaitsForGitAccount', {
                                        count: forecast.worksWithoutGitAccount,
                                    })}
                                </span>
                            </div>
                        )}
                    </>
                )}

                {applyUnanswered && (
                    <div
                        role="status"
                        className="p-3.5 rounded-xl bg-warning/10 border border-warning/20 text-sm flex items-start gap-2"
                    >
                        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
                        <span className="leading-relaxed">{t('applyUnanswered')}</span>
                    </div>
                )}

                {needsOtherName && (
                    <p id={otherNameId} className="text-xs text-warning leading-relaxed">
                        {t('rename.blocked')}
                    </p>
                )}

                <div className="flex gap-2.5">
                    {preview.valid && (
                        <Button
                            onClick={handleApply}
                            disabled={isPending || isBlocked}
                            aria-describedby={needsOtherName ? otherNameId : undefined}
                            size="sm"
                            className="h-8 px-3.5 font-medium shadow-sm hover:shadow active:scale-[0.97] transition-all duration-150"
                        >
                            {isPending ? t('applying') : t('applyImport')}
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        onClick={onClose}
                        size="sm"
                        className="h-8 px-3 text-xs text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark active:scale-[0.97] transition-all duration-150"
                    >
                        {t('cancel')}
                    </Button>
                </div>
            </div>
        );
    }

    // Result step
    if (step === 'result' && result) {
        const counts = importResultCounts(result);
        const look = RESULT_LOOKS[importOutcome(result)];
        const ResultIcon = look.Icon;
        const createdRepositories = result.createdRepositories ?? [];
        return (
            <div className="space-y-4">
                <div className={`rounded-xl border overflow-hidden ${look.frame}`}>
                    <div className={`px-5 py-4 flex items-center gap-3 border-b ${look.header}`}>
                        <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${look.badge}`}
                        >
                            <ResultIcon className={`w-4 h-4 ${look.icon}`} />
                        </div>
                        <h3
                            ref={resultHeading}
                            tabIndex={-1}
                            className="font-semibold text-sm outline-none"
                        >
                            {t(look.title)}
                        </h3>
                    </div>

                    {counts.length > 0 && (
                        <div className="divide-y divide-border/30 dark:divide-border-dark/30">
                            {counts.map(({ key, count }) => (
                                <div
                                    key={key}
                                    className="px-5 py-2.5 flex items-center justify-between gap-3 text-sm"
                                >
                                    <span className="text-text-muted dark:text-text-muted-dark">
                                        {t(key)}
                                    </span>
                                    <span className="font-semibold tabular-nums text-text dark:text-text-dark">
                                        {count}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {createdRepositories.length > 0 && (
                    <div className="rounded-xl border border-border/50 dark:border-border-dark/50 overflow-hidden">
                        <div className="px-4 py-3 border-b border-border/40 dark:border-border-dark/40 bg-surface-secondary dark:bg-surface-secondary-dark">
                            <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted dark:text-text-muted-dark">
                                {t('createdRepositories')}
                            </h4>
                        </div>
                        <ul className="divide-y divide-border/30 dark:divide-border-dark/30">
                            {createdRepositories.map((fullName) => (
                                <li
                                    key={fullName}
                                    className="px-4 py-2.5 text-sm text-text dark:text-text-dark break-all"
                                >
                                    <span dir="auto">{fullName}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {result.warnings.length > 0 && (
                    <div className="rounded-xl border border-warning/20 overflow-hidden">
                        <div className="px-4 py-2.5 bg-warning/10 border-b border-warning/20">
                            <h4 className="text-xs font-semibold uppercase tracking-wider text-warning">
                                {t('warnings')}
                            </h4>
                        </div>
                        <ul className="px-4 py-3 space-y-1.5 text-xs">
                            {result.warnings.map((w, i) => (
                                <li
                                    key={i}
                                    className="flex items-start gap-2 text-text-muted dark:text-text-muted-dark"
                                >
                                    <span className="mt-1.5 w-1 h-1 rounded-full bg-warning shrink-0" />
                                    <span dir="auto">{w}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {result.errors.length > 0 && (
                    <div className="rounded-xl border border-destructive/20 overflow-hidden">
                        <div className="px-4 py-2.5 bg-destructive/10 border-b border-destructive/20">
                            <h4 className="text-xs font-semibold uppercase tracking-wider text-destructive/80">
                                {t('errors')}
                            </h4>
                        </div>
                        <ul className="px-4 py-3 space-y-1.5 text-xs">
                            {result.errors.map((e, i) => (
                                <li
                                    key={i}
                                    className="flex items-start gap-2 text-text-muted dark:text-text-muted-dark"
                                >
                                    <span className="mt-1.5 w-1 h-1 rounded-full bg-destructive shrink-0" />
                                    <span dir="auto">{e}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                <Button
                    variant="ghost"
                    onClick={onClose}
                    size="sm"
                    className="h-8 px-3 text-xs font-medium text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark active:scale-[0.97] transition-all duration-150"
                >
                    {t('done')}
                </Button>
            </div>
        );
    }

    return null;
}

const NOT_OVERWRITABLE_TEXTS = {
    'other-owner': 'notOverwritable.otherOwner',
    'several-works': 'notOverwritable.severalWorks',
} as const satisfies Record<NonNullable<ImportConflict['notOverwritable']>, string>;

/** The frame, header, badge, icon and title of each way an import can end. */
const RESULT_LOOKS: Record<
    ImportOutcome,
    {
        frame: string;
        header: string;
        badge: string;
        Icon: typeof Check;
        icon: string;
        title: 'resultSuccess' | 'resultPartial' | 'resultFailed';
    }
> = {
    success: {
        frame: 'border-green-200 dark:border-green-800',
        header: 'bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-800',
        badge: 'bg-green-100 dark:bg-green-900/40',
        Icon: Check,
        icon: 'text-green-600 dark:text-green-400',
        title: 'resultSuccess',
    },
    partial: {
        frame: 'border-warning/20',
        header: 'bg-warning/10 border-warning/20',
        badge: 'bg-warning/15',
        Icon: AlertTriangle,
        icon: 'text-warning',
        title: 'resultPartial',
    },
    failed: {
        frame: 'border-destructive/20',
        header: 'bg-destructive/10 border-destructive/20',
        badge: 'bg-destructive/15',
        Icon: X,
        icon: 'text-destructive',
        title: 'resultFailed',
    },
};

function showOutcomeToast(outcome: ImportOutcome, texts: Record<ImportOutcome, string>): void {
    if (outcome === 'success') {
        toast.success(texts.success);
        return;
    }
    if (outcome === 'partial') {
        toast.warning(texts.partial);
        return;
    }
    toast.error(texts.failed);
}
