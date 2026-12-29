'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AlertCircle, CheckCircle2, FileText, Loader2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { downloadFromUrl } from './downloadFromUrl';
import { safeHttpsUrl } from '@/lib/utils/safe-link';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { isItemsUnavailable, ITEMS_UNAVAILABLE } from '@/lib/works/items-unavailable.shared';
import { TextArrow } from '@/components/ui/text-arrow';
import { useItemsContext } from './ItemsContext';

interface ItemImportWizardProps {
    workId: string;
    isOpen: boolean;
    onClose: () => void;
}

type WizardStep = 'upload' | 'mapping' | 'preview' | 'confirm' | 'results';
type DuplicateStrategy = 'skip' | 'update';

interface ImportRowData {
    name?: string;
    description?: string;
    source_url?: string;
    category?: string;
    categories?: string[];
    tags?: string[];
    slug?: string;
    featured?: boolean;
    order?: number;
    brand?: string;
    brand_logo_url?: string;
    images?: string[];
    price?: string;
}

interface ImportRowValidation {
    rowIndex: number;
    valid: boolean;
    errors: string[];
    warnings: string[];
    data?: ImportRowData;
    duplicate?: { slug?: string; source_url?: string };
}

interface ImportValidationResponse {
    headers: string[];
    suggestedMapping: Record<string, string>;
    validationResults: ImportRowValidation[];
    summary: { total: number; valid: number; invalid: number; duplicates: number };
}

interface ImportResult {
    total: number;
    created: number;
    updated: number;
    skipped: number;
    errors: { rowIndex: number; message: string }[];
    pages_not_renewed?: number;
    pr_url?: string;
    pr_number?: number;
    direct_commit?: boolean;
}

/**
 * Canonical importable field names, kept in lockstep with
 * `packages/agent/src/items-generator/column-mapping.ts:ALL_IMPORT_FIELDS`.
 * Inlined client-side because the list is small + stable; revisit when
 * the contract becomes dynamic (custom per-directory fields).
 */
const CANONICAL_FIELDS = [
    'name',
    'description',
    'source_url',
    'category',
    'categories',
    'tags',
    'slug',
    'featured',
    'order',
    'brand',
    'brand_logo_url',
    'images',
] as const;
const STORE_FIELDS = [...CANONICAL_FIELDS, 'price'] as const;
const SKIP_OPTION = '__skip__';
const PREVIEW_ROWS = 200;

const ACCEPTED_FILE_RE = /\.(csv|xlsx|xls)$/i;

/**
 * Phase 2 (EW-533) import wizard: Upload → Mapping → Preview. No writes.
 * The Execute step (Phase 3) will replace the "Close" button in Preview
 * with a "Confirm Import" action.
 */
export function ItemImportWizard({ workId, isOpen, onClose }: ItemImportWizardProps) {
    const t = useTranslations('dashboard.workDetail.items.import');
    const [step, setStep] = useState<WizardStep>('upload');
    const [file, setFile] = useState<File | null>(null);
    const [mapping, setMapping] = useState<Record<string, string>>({});
    const [validation, setValidation] = useState<ImportValidationResponse | null>(null);
    const [isWorking, setIsWorking] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [maxRows, setMaxRows] = useState<number>(500);
    const [dragActive, setDragActive] = useState(false);
    const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');
    const [defaultStatus, setDefaultStatus] = useState<string>('pending');
    const [executionResult, setExecutionResult] = useState<ImportResult | null>(null);

    const reset = useCallback(() => {
        setStep('upload');
        setFile(null);
        setMapping({});
        setValidation(null);
        setError(null);
        setIsWorking(false);
        setDragActive(false);
        setDuplicateStrategy('skip');
        setDefaultStatus('pending');
        setExecutionResult(null);
    }, []);

    useEffect(() => {
        if (!isOpen) {
            reset();
            return;
        }
        let cancelled = false;
        // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
        fetch(`/api/works/${workId}/import-items/settings`, { credentials: 'include' })
            .then((r) => r.json())
            .then((data: { import_max_rows?: number } | null) => {
                if (!cancelled && typeof data?.import_max_rows === 'number') {
                    setMaxRows(data.import_max_rows);
                }
            })
            .catch(() => {
                // Use default 500.
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, workId, reset]);

    const explainRefusal = useCallback(
        async (response: Response): Promise<string> => {
            const refusal = await readRefusal(response);
            if (refusal?.code === ITEMS_UNAVAILABLE) {
                return t('errors.unavailable');
            }
            if (refusal?.message === undefined) {
                return t('errors.request', { status: response.status });
            }
            return String(refusal.message);
        },
        [t],
    );

    const runValidate = useCallback(
        async (chosenFile: File, currentMapping: Record<string, string>) => {
            setIsWorking(true);
            setError(null);
            try {
                const formData = new FormData();
                formData.append('file', chosenFile);
                formData.append('mapping', JSON.stringify(stripSkippedFields(currentMapping)));
                // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
                const response = await fetch(`/api/works/${workId}/import-items/validate`, {
                    method: 'POST',
                    body: formData,
                    credentials: 'include',
                });
                if (!response.ok) {
                    setError(await explainRefusal(response));
                    return null;
                }
                const data = (await response.json()) as ImportValidationResponse;
                setValidation(data);
                setMapping((prev) =>
                    Object.keys(prev).length > 0 ? prev : { ...data.suggestedMapping, ...prev },
                );
                return data;
            } catch (e) {
                setError(readableErrorMessage(e, t('errors.validate')));
                return null;
            } finally {
                setIsWorking(false);
            }
        },
        [workId, t, explainRefusal],
    );

    const handleFileSelected = async (chosenFile: File) => {
        if (!ACCEPTED_FILE_RE.test(chosenFile.name)) {
            setError(t('errors.fileType'));
            return;
        }
        setFile(chosenFile);
        const result = await runValidate(chosenFile, {});
        if (result) {
            setStep('mapping');
        }
    };

    const handleRevalidateWithMapping = async () => {
        if (!file) return;
        const result = await runValidate(file, mapping);
        if (result) {
            setStep('preview');
        }
    };

    const [downloadingSample, setDownloadingSample] = useState<'csv' | 'xlsx' | null>(null);
    const handleDownloadSample = async (format: 'csv' | 'xlsx') => {
        if (downloadingSample) return;
        setDownloadingSample(format);
        try {
            await downloadFromUrl(`/api/works/${workId}/import-items/sample?format=${format}`);
        } catch (e) {
            const reason = readableErrorMessage(e, '');
            if (isItemsUnavailable(e)) {
                toast.error(t('errors.unavailable'));
            } else if (reason) {
                toast.error(t('errors.sampleReason', { reason }));
            } else {
                toast.error(t('errors.sample'));
            }
        } finally {
            setDownloadingSample(null);
        }
    };

    const handleExecute = async () => {
        if (!validation) return;
        setIsWorking(true);
        setError(null);
        try {
            // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
            const response = await fetch(`/api/works/${workId}/import-items`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    rows: validation.validationResults,
                    duplicate_strategy: duplicateStrategy,
                    default_status: defaultStatus,
                }),
            });
            if (!response.ok) {
                setError(await explainRefusal(response));
                return;
            }
            const result = (await response.json()) as ImportResult;
            setExecutionResult(result);
            setStep('results');
        } catch (e) {
            setError(readableErrorMessage(e, t('errors.execute')));
        } finally {
            setIsWorking(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-4xl">
                <DialogHeader>
                    <div className="flex items-start justify-between">
                        <div>
                            <DialogTitle>
                                <span className="text-lg font-semibold text-text dark:text-text-dark">
                                    {t('title')}
                                </span>
                            </DialogTitle>
                            <DialogDescription>{t('description')}</DialogDescription>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={t('close')}
                            className="text-text-muted hover:text-text dark:text-text-muted-dark dark:hover:text-text-dark"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                    <WizardSteps current={step} />
                </DialogHeader>

                {error ? <ErrorBanner message={error} onDismiss={() => setError(null)} /> : null}

                {step === 'upload' ? (
                    <UploadStep
                        dragActive={dragActive}
                        setDragActive={setDragActive}
                        isWorking={isWorking}
                        onFileSelected={handleFileSelected}
                        onDownloadSample={handleDownloadSample}
                        downloadingSample={downloadingSample}
                        maxRows={maxRows}
                    />
                ) : null}

                {step === 'mapping' && validation ? (
                    <MappingStep
                        headers={validation.headers}
                        mapping={mapping}
                        onMappingChange={setMapping}
                    />
                ) : null}

                {step === 'preview' && validation ? <PreviewStep validation={validation} /> : null}

                {step === 'confirm' && validation ? (
                    <ConfirmStep
                        validation={validation}
                        duplicateStrategy={duplicateStrategy}
                        onDuplicateStrategyChange={setDuplicateStrategy}
                        defaultStatus={defaultStatus}
                        onDefaultStatusChange={setDefaultStatus}
                    />
                ) : null}

                {step === 'results' && executionResult ? (
                    <ResultsStep result={executionResult} />
                ) : null}

                <DialogFooter>
                    {step === 'upload' ? (
                        <Button variant="ghost" onClick={onClose}>
                            {t('cancel')}
                        </Button>
                    ) : null}
                    {step === 'mapping' ? (
                        <>
                            <Button variant="ghost" onClick={() => setStep('upload')}>
                                {t('back')}
                            </Button>
                            <Button
                                onClick={handleRevalidateWithMapping}
                                disabled={isWorking}
                                loading={isWorking}
                            >
                                {t('continue')}
                            </Button>
                        </>
                    ) : null}
                    {step === 'preview' && validation ? (
                        <>
                            <Button variant="ghost" onClick={() => setStep('mapping')}>
                                {t('back')}
                            </Button>
                            <Button
                                onClick={() => setStep('confirm')}
                                disabled={validation.summary.valid === 0}
                            >
                                {t('continue')}
                            </Button>
                        </>
                    ) : null}
                    {step === 'confirm' ? (
                        <>
                            <Button variant="ghost" onClick={() => setStep('preview')}>
                                {t('back')}
                            </Button>
                            <Button
                                onClick={handleExecute}
                                disabled={isWorking}
                                loading={isWorking}
                            >
                                {t('confirmImport')}
                            </Button>
                        </>
                    ) : null}
                    {step === 'results' ? <Button onClick={onClose}>{t('done')}</Button> : null}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

// ---------------------------------------------------------------------------

function WizardSteps({ current }: { current: WizardStep }) {
    const t = useTranslations('dashboard.workDetail.items.import');
    const steps: { id: WizardStep; label: string }[] = [
        { id: 'upload', label: t('steps.upload') },
        { id: 'mapping', label: t('steps.mapping') },
        { id: 'preview', label: t('steps.preview') },
        { id: 'confirm', label: t('steps.confirm') },
        { id: 'results', label: t('steps.results') },
    ];
    const currentIdx = steps.findIndex((s) => s.id === current);
    return (
        <div className="flex flex-wrap items-center gap-2 mt-4 text-xs">
            {steps.map((s, idx) => (
                <div key={s.id} className="flex items-center gap-2">
                    <span
                        className={cn(
                            'inline-flex items-center justify-center w-6 h-6 rounded-full',
                            idx === currentIdx
                                ? 'bg-button-primary text-button-primary-foreground'
                                : idx < currentIdx
                                  ? 'bg-success text-white'
                                  : 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-muted dark:text-text-muted-dark',
                        )}
                    >
                        {idx < currentIdx ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                    </span>
                    <span
                        className={cn(
                            idx === currentIdx
                                ? 'text-text dark:text-text-dark font-medium'
                                : 'text-text-muted dark:text-text-muted-dark',
                        )}
                    >
                        {s.label}
                    </span>
                    {idx < steps.length - 1 ? (
                        <span className="text-text-muted dark:text-text-muted-dark">
                            <TextArrow />
                        </span>
                    ) : null}
                </div>
            ))}
        </div>
    );
}

// ---------------------------------------------------------------------------

interface UploadStepProps {
    dragActive: boolean;
    setDragActive: (v: boolean) => void;
    isWorking: boolean;
    onFileSelected: (file: File) => void;
    onDownloadSample: (format: 'csv' | 'xlsx') => void;
    downloadingSample: 'csv' | 'xlsx' | null;
    maxRows: number;
}

function UploadStep({
    dragActive,
    setDragActive,
    isWorking,
    onFileSelected,
    onDownloadSample,
    downloadingSample,
    maxRows,
}: UploadStepProps) {
    const t = useTranslations('dashboard.workDetail.items.import');
    return (
        <div className="space-y-4">
            <div
                onDragEnter={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                }}
                onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                }}
                onDragLeave={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                }}
                onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const dropped = e.dataTransfer.files?.[0];
                    if (dropped) onFileSelected(dropped);
                }}
                className={cn(
                    'rounded-lg border-2 border-dashed p-10 text-center',
                    'transition-colors',
                    dragActive
                        ? 'border-button-primary bg-button-primary/5'
                        : 'border-border dark:border-border-dark',
                )}
            >
                {isWorking ? (
                    <div className="flex flex-col items-center gap-2 text-text-muted dark:text-text-muted-dark">
                        <Loader2 className="w-8 h-8 animate-spin" />
                        <span>{t('upload.checking')}</span>
                    </div>
                ) : (
                    <>
                        <Upload className="w-10 h-10 mx-auto text-text-muted dark:text-text-muted-dark mb-3" />
                        <p className="text-sm text-text dark:text-text-dark mb-1">
                            {t('upload.drop')}
                        </p>
                        <p className="text-xs text-text-muted dark:text-text-muted-dark mb-4">
                            {t('upload.or')}
                        </p>
                        <label className="inline-block">
                            <input
                                type="file"
                                accept=".csv,.xls,.xlsx"
                                className="sr-only"
                                onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) onFileSelected(f);
                                    // Reset so re-selecting the same file fires `change`.
                                    e.target.value = '';
                                }}
                            />
                            <span className="inline-flex items-center gap-2 px-4 py-2 rounded-sm bg-button-primary text-button-primary-foreground cursor-pointer text-sm hover:bg-button-primary-hover">
                                <FileText className="w-4 h-4" />
                                {t('upload.browse')}
                            </span>
                        </label>
                        <p className="text-xs text-text-muted dark:text-text-muted-dark mt-4">
                            {t('upload.limit', { count: maxRows })}
                        </p>
                    </>
                )}
            </div>
            <div className="flex items-center justify-between text-xs text-text-muted dark:text-text-muted-dark">
                <span>{t('upload.sampleHint')}</span>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        className="underline hover:no-underline inline-flex items-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed disabled:no-underline"
                        disabled={downloadingSample !== null}
                        onClick={() => onDownloadSample('csv')}
                    >
                        {downloadingSample === 'csv' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                        ) : null}
                        {downloadingSample === 'csv'
                            ? t('upload.downloadingCsv')
                            : t('upload.sampleCsv')}
                    </button>
                    <button
                        type="button"
                        className="underline hover:no-underline inline-flex items-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed disabled:no-underline"
                        disabled={downloadingSample !== null}
                        onClick={() => onDownloadSample('xlsx')}
                    >
                        {downloadingSample === 'xlsx' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                        ) : null}
                        {downloadingSample === 'xlsx'
                            ? t('upload.downloadingExcel')
                            : t('upload.sampleExcel')}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ---------------------------------------------------------------------------

interface MappingStepProps {
    headers: string[];
    mapping: Record<string, string>;
    onMappingChange: (next: Record<string, string>) => void;
}

function MappingStep({ headers, mapping, onMappingChange }: MappingStepProps) {
    const { hasPrice } = useItemsContext();
    const fields = hasPrice ? STORE_FIELDS : CANONICAL_FIELDS;
    const t = useTranslations('dashboard.workDetail.items.import');
    const usedTargets = useMemo(() => {
        const counts: Record<string, number> = {};
        for (const value of Object.values(mapping)) {
            if (value && value !== SKIP_OPTION) {
                counts[value] = (counts[value] ?? 0) + 1;
            }
        }
        return counts;
    }, [mapping]);

    return (
        <div className="space-y-3 max-h-[50vh] overflow-y-auto">
            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {t.rich('mapping.intro', { code: (chunks) => <code>{chunks}</code> })}
            </p>
            <table className="w-full text-sm">
                <thead>
                    <tr className="text-start border-b border-border dark:border-border-dark">
                        <th className="py-2 font-medium text-text-muted dark:text-text-muted-dark">
                            {t('mapping.fileColumn')}
                        </th>
                        <th className="py-2 font-medium text-text-muted dark:text-text-muted-dark">
                            {t('mapping.itemField')}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {headers.map((header) => {
                        const current = mapping[header] ?? SKIP_OPTION;
                        const isDuplicate =
                            current !== SKIP_OPTION && (usedTargets[current] ?? 0) > 1;
                        return (
                            <tr
                                key={header}
                                className="border-b border-border/50 dark:border-border-dark/50"
                            >
                                <td className="py-2 font-mono text-xs">{header}</td>
                                <td className="py-2">
                                    <select
                                        value={current}
                                        onChange={(e) =>
                                            onMappingChange({
                                                ...mapping,
                                                [header]: e.target.value,
                                            })
                                        }
                                        className={cn(
                                            'rounded-sm border bg-surface dark:bg-surface-dark px-2 py-1 text-sm',
                                            isDuplicate
                                                ? 'border-danger'
                                                : 'border-border dark:border-border-dark',
                                        )}
                                    >
                                        <option value={SKIP_OPTION}>{t('mapping.skip')}</option>
                                        {fields.map((field) => (
                                            <option key={field} value={field}>
                                                {field}
                                            </option>
                                        ))}
                                    </select>
                                    {isDuplicate ? (
                                        <span className="ms-2 text-xs text-danger">
                                            {t('mapping.alreadyMapped')}
                                        </span>
                                    ) : null}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

// ---------------------------------------------------------------------------

function PreviewStep({ validation }: { validation: ImportValidationResponse }) {
    const t = useTranslations('dashboard.workDetail.items.import');
    const { summary, validationResults } = validation;
    return (
        <div className="space-y-4 max-h-[55vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4 text-sm">
                <SummaryCard label={t('preview.total')} value={summary.total} />
                <SummaryCard label={t('preview.valid')} value={summary.valid} tone="success" />
                <SummaryCard label={t('preview.invalid')} value={summary.invalid} tone="danger" />
                <SummaryCard
                    label={t('preview.duplicates')}
                    value={summary.duplicates}
                    tone="warning"
                />
            </div>
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('preview.note')}</p>
            <table className="w-full text-sm">
                <thead>
                    <tr className="text-start border-b border-border dark:border-border-dark">
                        <th className="py-2 w-12">{t('preview.row')}</th>
                        <th className="py-2 w-24">{t('preview.status')}</th>
                        <th className="py-2">{t('preview.problems')}</th>
                    </tr>
                </thead>
                <tbody>
                    {validationResults.slice(0, PREVIEW_ROWS).map((row) => (
                        <tr
                            key={row.rowIndex}
                            className="border-b border-border/50 dark:border-border-dark/50 align-top"
                        >
                            <td className="py-2 font-mono">{row.rowIndex + 1}</td>
                            <td className="py-2">
                                <RowStatusBadge row={row} />
                            </td>
                            <td className="py-2">
                                {row.errors.length === 0 && row.warnings.length === 0 ? (
                                    <span className="text-text-muted dark:text-text-muted-dark">
                                        —
                                    </span>
                                ) : (
                                    <ul className="space-y-0.5">
                                        {row.errors.map((e, i) => (
                                            <li
                                                key={`e-${i}`}
                                                className="text-danger text-xs flex items-start gap-1"
                                            >
                                                <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                                                {e}
                                            </li>
                                        ))}
                                        {row.warnings.map((w, i) => (
                                            <li
                                                key={`w-${i}`}
                                                className="text-warning text-xs flex items-start gap-1"
                                            >
                                                <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                                                {w}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {row.duplicate ? (
                                    <p className="text-xs text-warning mt-1">
                                        {t('preview.duplicateOf')}
                                        {row.duplicate.slug ? ` (slug: ${row.duplicate.slug})` : ''}
                                        {row.duplicate.source_url
                                            ? ` (url: ${row.duplicate.source_url})`
                                            : ''}
                                    </p>
                                ) : null}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {validationResults.length > PREVIEW_ROWS ? (
                <p className="text-xs text-text-muted dark:text-text-muted-dark text-center">
                    {t('preview.firstRows', {
                        shown: PREVIEW_ROWS,
                        total: validationResults.length,
                    })}
                </p>
            ) : null}
        </div>
    );
}

function RowStatusBadge({ row }: { row: ImportRowValidation }) {
    const t = useTranslations('dashboard.workDetail.items.import');
    if (!row.valid) {
        return (
            <span className="inline-flex items-center gap-1 text-xs text-danger">
                <AlertCircle className="w-3 h-3" /> {t('preview.rowInvalid')}
            </span>
        );
    }
    if (row.duplicate) {
        return (
            <span className="inline-flex items-center gap-1 text-xs text-warning">
                <AlertCircle className="w-3 h-3" /> {t('preview.rowDuplicate')}
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 text-xs text-success">
            <CheckCircle2 className="w-3 h-3" /> {t('preview.rowValid')}
        </span>
    );
}

// ---------------------------------------------------------------------------

interface ConfirmStepProps {
    validation: ImportValidationResponse;
    duplicateStrategy: DuplicateStrategy;
    onDuplicateStrategyChange: (strategy: DuplicateStrategy) => void;
    defaultStatus: string;
    onDefaultStatusChange: (status: string) => void;
}

function ConfirmStep({
    validation,
    duplicateStrategy,
    onDuplicateStrategyChange,
    defaultStatus,
    onDefaultStatusChange,
}: ConfirmStepProps) {
    const t = useTranslations('dashboard.workDetail.items.import');
    const { summary } = validation;
    const toImport = summary.valid - (duplicateStrategy === 'skip' ? summary.duplicates : 0);
    const createdKey = duplicateStrategy === 'update' ? 'confirm.createOrUpdate' : 'confirm.create';
    return (
        <div className="space-y-4">
            <p className="text-sm text-text dark:text-text-dark">
                {t.rich('confirm.intro', {
                    action: t('confirmImport'),
                    strong: (chunks) => <strong>{chunks}</strong>,
                })}
            </p>
            <div className="grid grid-cols-1 @md/main:grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs font-medium text-text-muted dark:text-text-muted-dark mb-1.5">
                        {t('confirm.duplicates')}
                    </label>
                    <select
                        value={duplicateStrategy}
                        onChange={(e) =>
                            onDuplicateStrategyChange(e.target.value as DuplicateStrategy)
                        }
                        className="w-full rounded-sm border border-border dark:border-border-dark bg-surface dark:bg-surface-dark px-2 py-1.5 text-sm"
                    >
                        <option value="skip">{t('confirm.skip')}</option>
                        <option value="update">{t('confirm.update')}</option>
                    </select>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1">
                        {duplicateStrategy === 'skip'
                            ? t('confirm.skipHint', { count: summary.duplicates })
                            : t('confirm.updateHint', { count: summary.duplicates })}
                    </p>
                    {duplicateStrategy === 'update' && (
                        <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1">
                            {t('confirm.updateKeeps')}
                        </p>
                    )}
                </div>
                <div>
                    <label className="block text-xs font-medium text-text-muted dark:text-text-muted-dark mb-1.5">
                        {t('confirm.status')}
                    </label>
                    <select
                        value={defaultStatus}
                        onChange={(e) => onDefaultStatusChange(e.target.value)}
                        className="w-full rounded-sm border border-border dark:border-border-dark bg-surface dark:bg-surface-dark px-2 py-1.5 text-sm"
                    >
                        <option value="pending">{t('confirm.pending')}</option>
                        <option value="published">{t('confirm.published')}</option>
                    </select>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1">
                        {t('confirm.statusHint')}
                    </p>
                </div>
            </div>
            <div
                className={cn(
                    'rounded-md border px-4 py-3 text-sm',
                    'bg-card dark:bg-card-primary-dark/30',
                    'border-card-border dark:border-border-secondary-dark',
                )}
            >
                <p className="font-medium text-text dark:text-text-dark mb-2">
                    {t('confirm.summary')}
                </p>
                <ul className="space-y-1 text-text-muted dark:text-text-muted-dark text-xs">
                    <li>
                        {t.rich(createdKey, {
                            count: toImport,
                            value: (chunks) => (
                                <strong className="text-text dark:text-text-dark">{chunks}</strong>
                            ),
                        })}
                    </li>
                    {summary.invalid > 0 ? (
                        <li>
                            {t.rich('confirm.invalidRows', {
                                count: summary.invalid,
                                value: (chunks) => (
                                    <strong className="text-danger">{chunks}</strong>
                                ),
                            })}
                        </li>
                    ) : null}
                    {duplicateStrategy === 'skip' && summary.duplicates > 0 ? (
                        <li>
                            {t.rich('confirm.duplicateRows', {
                                count: summary.duplicates,
                                value: (chunks) => (
                                    <strong className="text-warning">{chunks}</strong>
                                ),
                            })}
                        </li>
                    ) : null}
                </ul>
                <p className="text-xs text-text-muted dark:text-text-muted-dark mt-2">
                    {t('confirm.commitNote')}
                </p>
            </div>
        </div>
    );
}

interface ResultsStepProps {
    result: ImportResult;
}

function ResultsStep({ result }: ResultsStepProps) {
    const t = useTranslations('dashboard.workDetail.items.import');
    const pagesNotRenewed = result.pages_not_renewed ?? 0;
    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{t('results.completed')}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4 text-sm">
                <SummaryCard label={t('results.created')} value={result.created} tone="success" />
                <SummaryCard label={t('results.updated')} value={result.updated} tone="success" />
                <SummaryCard label={t('results.skipped')} value={result.skipped} tone="warning" />
                <SummaryCard
                    label={t('results.errors')}
                    value={result.errors.length}
                    tone="danger"
                />
            </div>
            {result.pr_url ? (
                <div className="rounded-md border border-card-border dark:border-border-secondary-dark bg-card dark:bg-card-primary-dark/30 px-4 py-3 text-sm">
                    <p className="font-medium text-text dark:text-text-dark mb-1">
                        {t('results.prOpened', { number: String(result.pr_number ?? '') })}
                    </p>
                    <a
                        href={safeHttpsUrl(result.pr_url) ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-button-primary underline break-all"
                    >
                        {result.pr_url}
                    </a>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1">
                        {t('results.prNote')}
                    </p>
                </div>
            ) : null}
            {result.direct_commit ? (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('results.directCommit')}
                </p>
            ) : null}
            {pagesNotRenewed > 0 && (
                <p className="text-sm text-warning">
                    {t('results.pagesNotRenewed', { count: pagesNotRenewed })}
                </p>
            )}
            {result.errors.length > 0 ? (
                <div className="space-y-2">
                    <p className="text-sm font-medium text-danger">{t('results.rowErrors')}</p>
                    <ul className="space-y-1 max-h-60 overflow-y-auto">
                        {result.errors.map((err, idx) => (
                            <li
                                key={idx}
                                className="text-xs text-danger flex items-start gap-2 rounded-sm border border-danger/20 bg-danger/5 px-2 py-1.5"
                            >
                                <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                                <span>
                                    {t.rich('results.rowError', {
                                        row: err.rowIndex + 1,
                                        message: err.message,
                                        strong: (chunks) => <strong>{chunks}</strong>,
                                    })}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

function SummaryCard({
    label,
    value,
    tone,
}: {
    label: string;
    value: number;
    tone?: 'success' | 'danger' | 'warning';
}) {
    return (
        <div
            className={cn(
                'rounded-md border px-3 py-2',
                'bg-card dark:bg-card-primary-dark/30',
                'border-card-border dark:border-border-secondary-dark',
            )}
        >
            <div
                className={cn(
                    'text-2xl font-semibold',
                    tone === 'success' && 'text-success',
                    tone === 'danger' && 'text-danger',
                    tone === 'warning' && 'text-warning',
                    !tone && 'text-text dark:text-text-dark',
                )}
            >
                {value}
            </div>
            <div className="text-xs text-text-muted dark:text-text-muted-dark">{label}</div>
        </div>
    );
}

function ErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
    const t = useTranslations('dashboard.workDetail.items.import');
    return (
        <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span className="flex-1">{message}</span>
            <button type="button" onClick={onDismiss} aria-label={t('dismiss')}>
                <X className="w-4 h-4" />
            </button>
        </div>
    );
}

async function readRefusal(
    response: Response,
): Promise<{ message?: unknown; code?: unknown } | null> {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function stripSkippedFields(mapping: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(mapping)) {
        if (value && value !== SKIP_OPTION) {
            out[key] = value;
        }
    }
    return out;
}
