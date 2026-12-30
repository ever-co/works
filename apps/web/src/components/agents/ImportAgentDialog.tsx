'use client';

import { useRef, useState, useTransition, type ChangeEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { FileJson, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { importAgentAction, type ImportAgentRefusal } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useRouter } from '@/i18n/navigation';
import {
    AGENT_FILE_MAX_BYTES,
    readAgentFile,
    type AgentFilePreview,
    type AgentFileProblem,
    type AgentFileReading,
} from '@/lib/agent-file';
import type { AgentImportConflictMode, AgentImportOptions, AgentScope } from '@/lib/api/agents';
import { ROUTES } from '@/lib/constants';
import { ImportAgentPlace } from './ImportAgentPlace';

const CONFLICT_CHOICES = ['rename', 'skip', 'overwrite'] as const;

const CONFLICT_LABEL_KEY = {
    rename: 'conflictRename',
    skip: 'conflictSkip',
    overwrite: 'conflictOverwrite',
} as const satisfies Record<AgentImportConflictMode, string>;

const LABEL_CLASSES = 'text-xs text-text-muted dark:text-text-muted-dark';
const VALUE_CLASSES = 'min-w-0 break-words text-text dark:text-text-dark';

function optionsFor(
    onConflict: AgentImportConflictMode,
    scope: AgentScope,
    placeId: string,
): AgentImportOptions {
    const options: AgentImportOptions = { onConflict, overrideScope: scope };
    if (scope === 'mission') options.missionId = placeId;
    if (scope === 'idea') options.ideaId = placeId;
    if (scope === 'work') options.workId = placeId;
    return options;
}

async function readChosenFile(file: File): Promise<AgentFileReading> {
    if (file.size > AGENT_FILE_MAX_BYTES) return { ok: false, problem: 'tooLarge' };
    const text = await file.text().catch(() => '');
    return readAgentFile(text);
}

/** Import one Agent from a file: choose it, look at what is in it, say where it goes. */
export function ImportAgentDialog({ onClose }: { onClose: () => void }) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const router = useRouter();
    const [reading, setReading] = useState<AgentFileReading | null>(null);
    const [fileName, setFileName] = useState('');
    const [onConflict, setOnConflict] = useState<AgentImportConflictMode>('rename');
    const [scope, setScope] = useState<AgentScope>('tenant');
    const [placeId, setPlaceId] = useState('');
    const [refusal, setRefusal] = useState<ImportAgentRefusal | null>(null);
    const [isImporting, startImporting] = useTransition();

    const hasPlace = scope === 'tenant' || placeId !== '';
    const canImport = reading?.ok === true && hasPlace && !isImporting;

    const close = () => {
        if (!isImporting) onClose();
    };

    const chooseFile = async (file: File) => {
        setRefusal(null);
        setFileName(file.name);
        setReading(await readChosenFile(file));
    };

    const changeScope = (next: AgentScope) => {
        setScope(next);
        setPlaceId('');
        setRefusal(null);
    };

    const importAgent = () => {
        if (!canImport || !reading?.ok) return;
        const { envelope } = reading;
        setRefusal(null);
        startImporting(async () => {
            const options = optionsFor(onConflict, scope, placeId);
            const result = await importAgentAction(envelope, options).catch(() => null);
            if (!result?.ok) {
                setRefusal(result?.reason ?? 'failed');
                return;
            }
            const message = result.replaced
                ? t('replaced', { name: result.name })
                : t('imported', { name: result.name });
            const notes: string[] = [];
            if (result.scheduleLeftOut) {
                // A replaced Agent keeps its own schedule, a new one starts without any.
                notes.push(result.replaced ? t('scheduleKept') : t('scheduleLeftOut'));
            }
            if (result.teamsNotUpdated) {
                // For a renamed copy, replacing would overwrite the Agent that has the name.
                const teamsNote = result.renamed ? 'teamsNotUpdatedCopy' : 'teamsNotUpdated';
                notes.push(t(teamsNote));
            }
            const description = notes.length > 0 ? notes.join(' ') : undefined;
            toast.success(message, { description });
            onClose();
            router.push(ROUTES.DASHBOARD_AGENT(result.agentId));
        });
    };

    return (
        <Dialog open onOpenChange={close}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <div className="flex items-start gap-3">
                        <div className="shrink-0 w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                            <Upload className="w-4 h-4 text-primary" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                                {t('title')}
                            </DialogTitle>
                            <DialogDescription>{t('explainer')}</DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="space-y-5">
                    <FileChoice
                        fileName={fileName}
                        disabled={isImporting}
                        onChoose={(file) => void chooseFile(file)}
                    />
                    {reading?.ok === false && <FileProblem problem={reading.problem} />}
                    {reading?.ok && (
                        <>
                            <FilePreview preview={reading.preview} />
                            <ImportAgentPlace
                                scope={scope}
                                placeId={placeId}
                                disabled={isImporting}
                                onScopeChange={changeScope}
                                onPlaceChange={setPlaceId}
                            />
                            <ConflictChoice
                                value={onConflict}
                                disabled={isImporting}
                                onChange={setOnConflict}
                            />
                        </>
                    )}
                    {refusal && (
                        <p role="alert" className="text-xs text-danger">
                            {t(`refusal.${refusal}`)}
                        </p>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="ghost" size="sm" onClick={close} disabled={isImporting}>
                        {t('cancel')}
                    </Button>
                    <Button
                        size="sm"
                        onClick={importAgent}
                        disabled={!canImport}
                        loading={isImporting}
                        data-testid="agent-import-confirm"
                    >
                        {onConflict === 'overwrite' ? t('confirmOverwrite') : t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function FileChoice({
    fileName,
    disabled,
    onChoose,
}: {
    fileName: string;
    disabled: boolean;
    onChoose: (file: File) => void;
}) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const inputRef = useRef<HTMLInputElement>(null);

    const readInput = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        // The same file can be chosen again after it was corrected.
        event.target.value = '';
        if (file) onChoose(file);
    };

    return (
        <div className="flex flex-wrap items-center gap-3">
            <input
                ref={inputRef}
                type="file"
                accept=".json,application/json"
                onChange={readInput}
                className="hidden"
                aria-label={t('chooseFile')}
                data-testid="agent-import-file"
            />
            <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 border border-border dark:border-border-dark"
                onClick={() => inputRef.current?.click()}
                disabled={disabled}
            >
                <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                {fileName ? t('chooseOtherFile') : t('chooseFile')}
            </Button>
            {fileName && (
                <span dir="auto" className={`${LABEL_CLASSES} min-w-0 break-all`}>
                    {fileName}
                </span>
            )}
        </div>
    );
}

function FileProblem({ problem }: { problem: AgentFileProblem }) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    return (
        <p role="alert" className="text-xs text-danger" data-testid="agent-import-problem">
            {t(`problem.${problem}`)}
        </p>
    );
}

function FilePreview({ preview }: { preview: AgentFilePreview }) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const tPermissions = useTranslations('dashboard.agentsPage.permissions');
    const locale = useLocale();
    const known = preview.permissions.filter((permission) => tPermissions.has(permission));
    const permissionNames = known.map((permission) => tPermissions(permission));
    const permissions = new Intl.ListFormat(locale, { type: 'unit' }).format(permissionNames);

    return (
        <div
            className="rounded-lg border border-border/60 p-4 text-sm dark:border-border-dark/60"
            data-testid="agent-import-preview"
        >
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2">
                <dt className={LABEL_CLASSES}>{t('previewName')}</dt>
                <dd dir="auto" className={`${VALUE_CLASSES} font-medium`}>
                    {preview.name}
                </dd>
                {preview.title && (
                    <>
                        <dt className={LABEL_CLASSES}>{t('previewTitle')}</dt>
                        <dd dir="auto" className={VALUE_CLASSES}>
                            {preview.title}
                        </dd>
                    </>
                )}
                <dt className={LABEL_CLASSES}>{t('previewFiles')}</dt>
                <dd className={VALUE_CLASSES}>{preview.instructionFiles}</dd>
                <dt className={LABEL_CLASSES}>{t('previewPermissions')}</dt>
                <dd className={VALUE_CLASSES}>{permissions || t('previewNoPermissions')}</dd>
            </dl>
            <p className={`${LABEL_CLASSES} mt-3`}>{t('notCarried')}</p>
        </div>
    );
}

function ConflictChoice({
    value,
    disabled,
    onChange,
}: {
    value: AgentImportConflictMode;
    disabled: boolean;
    onChange: (next: AgentImportConflictMode) => void;
}) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    return (
        <fieldset className="space-y-2" disabled={disabled}>
            <legend className="mb-2 text-xs text-text-secondary dark:text-text-secondary-dark">
                {t('conflictLabel')}
            </legend>
            {CONFLICT_CHOICES.map((choice) => (
                <label
                    key={choice}
                    className="flex cursor-pointer items-start gap-2 text-sm text-text dark:text-text-dark"
                >
                    <input
                        type="radio"
                        name="agent-import-conflict"
                        value={choice}
                        checked={value === choice}
                        onChange={() => onChange(choice)}
                        className="mt-0.5 accent-primary"
                    />
                    {t(CONFLICT_LABEL_KEY[choice])}
                </label>
            ))}
            {value === 'overwrite' && (
                <p role="status" className="text-xs text-warning">
                    {t('overwriteWarning')}
                </p>
            )}
        </fieldset>
    );
}
