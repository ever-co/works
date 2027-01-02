'use client';

import { useCallback, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import type { KbDocumentBodyDto, UpdateKbDocumentInput } from '@ever-works/contracts';
import {
    deleteCompanyDocumentAction,
    saveCompanyDocumentAction,
    type CompanyDocumentResult,
} from '@/app/actions/company-documents';
import type { CompanyDocumentProblem } from '@/app/actions/company-document-problem';
import { noteLibraryChange } from '@/components/knowledge/reader-state-signal';
import { MarkdownField } from '@/components/markdown/MarkdownField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import {
    COMPANY_DOCUMENT_LIMITS,
    changedFields,
    companyDocumentChanges,
    companyDocumentFields,
    companyDocumentState,
    hasChanges,
    type CompanyDocumentFields,
} from '@/lib/kb/company-document';
import { useKeptText, type KeptText } from '@/lib/kb/use-kept-text';
import { CompanyDocumentNotice } from './CompanyDocumentNotice';
import { CompanyDocumentReadMark } from './CompanyDocumentReadMark';
import { CompanyDocumentTypeField } from './CompanyDocumentTypeField';
import { ConfirmDialog } from './ConfirmDialog';

interface CompanyDocumentEditorProps {
    organizationId: string;
    document: KbDocumentBodyDto;
    /** The newest version the person has read, 0 for none. Without it nothing is marked. */
    readRevision?: number;
}

type Step = 'save' | 'publish' | 'archive' | 'restore' | 'delete';
type DoneText = 'saved' | 'restoredAsDraft' | 'restoredPublished';

const TEXT_ROWS = 16;

/** Beside the one filled button of the form: visible as a button, but second to it. */
const QUIET = 'border border-border dark:border-border-dark';

function doneText(step: Step, document: KbDocumentBodyDto): DoneText {
    if (step !== 'restore') return 'saved';
    if (document.status === 'draft') return 'restoredAsDraft';
    const isReadByWorks = companyDocumentState(document) === 'stateActive';
    return isReadByWorks ? 'restoredPublished' : 'saved';
}

/**
 * Edits one company document. A save hands the text to every Work of the
 * company, so it happens when the person says so, never while they type; what
 * is not saved yet stays in the tab (`useKeptText`).
 */
export function CompanyDocumentEditor({
    organizationId,
    document,
    readRevision,
}: CompanyDocumentEditorProps) {
    const t = useTranslations('dashboard.memoryPage.companyDocument');
    const router = useRouter();
    const textId = useId();
    const [saved, setSaved] = useState(document);
    const [fields, setFields] = useState(() => companyDocumentFields(document));
    const [baseContentHash, setBaseContentHash] = useState(document.contentHash);
    const [step, setStep] = useState<Step | null>(null);
    const [confirming, setConfirming] = useState<'archive' | 'delete' | null>(null);
    const [problem, setProblem] = useState<CompanyDocumentProblem | null>(null);
    const [theirs, setTheirs] = useState<KbDocumentBodyDto | null>(null);
    const [isFromEarlier, setIsFromEarlier] = useState(false);
    const [done, setDone] = useState<DoneText | null>(null);
    const [isDeleted, setIsDeleted] = useState(false);

    const changed = useMemo(() => changedFields(fields, saved), [fields, saved]);
    const changes = companyDocumentChanges(changed);
    const isDirty = hasChanges(changed) && !isDeleted;
    const unsaved = useMemo<KeptText<Partial<CompanyDocumentFields>> | null>(
        () => (isDirty ? { fields: changed, baseContentHash } : null),
        [isDirty, changed, baseContentHash],
    );
    // Only the fields the person changed come back: what a colleague saved in
    // the others since then stays.
    const restoreKept = useCallback((kept: KeptText<Partial<CompanyDocumentFields>>) => {
        setFields((current) => ({ ...current, ...kept.fields }));
        if (kept.fields.body !== undefined) setBaseContentHash(kept.baseContentHash);
        setIsFromEarlier(true);
    }, []);
    useKeptText(`company-document:${document.id}`, unsaved, restoreKept);

    const isBusy = step !== null;
    const isArchived = saved.status === 'archived';
    const isDraft = saved.status === 'draft';
    const statusToRestore = saved.archivedFromStatus ?? 'active';
    const hasTitle = fields.title.trim().length > 0;
    const canSave = isDirty && hasTitle && !isBusy;
    const canPublish = hasTitle && !isBusy;

    const edit = (next: Partial<CompanyDocumentFields>) => {
        setFields((current) => ({ ...current, ...next }));
        setDone(null);
    };

    const save = async (
        nextStep: Step,
        sent: UpdateKbDocumentInput,
        basedOn: string | undefined = baseContentHash,
    ) => {
        setStep(nextStep);
        setProblem(null);
        setDone(null);
        const carriesText = sent.body !== undefined;
        const carriesFields = nextStep === 'save' || nextStep === 'publish';
        const failure: CompanyDocumentResult = { ok: false, problem: 'errorFailed' };
        const result = await saveCompanyDocumentAction({
            organizationId,
            docId: document.id,
            changes: sent,
            baseContentHash: carriesText ? basedOn : undefined,
        }).catch(() => failure);
        setStep(null);
        setConfirming(null);
        if (!result.ok) {
            setProblem(result.problem);
            setTheirs(result.current ?? null);
            return;
        }
        noteLibraryChange();
        setSaved(result.document);
        setTheirs(null);
        setDone(doneText(nextStep, result.document));
        // Archived or restored with a text still unsaved: it stays, and so does
        // the version it was written on.
        if (isDirty && !carriesFields) return;
        setBaseContentHash(result.document.contentHash);
        setIsFromEarlier(false);
        // Typed on while it saved: that text is newer and stays.
        setFields((current) =>
            current === fields ? companyDocumentFields(result.document) : current,
        );
    };

    const remove = async () => {
        setStep('delete');
        setProblem(null);
        const result = await deleteCompanyDocumentAction({
            organizationId,
            docId: document.id,
        }).catch(() => ({ ok: false as const, problem: 'errorFailed' as const }));
        if (!result.ok) {
            setStep(null);
            setConfirming(null);
            setProblem(result.problem);
            return;
        }
        noteLibraryChange();
        // Stays busy: the Memory page replaces this one.
        setIsDeleted(true);
        router.push(ROUTES.DASHBOARD_MEMORY);
    };

    const showTheirText = () => {
        if (!theirs) return;
        edit({ ...companyDocumentFields(theirs), ...changed, body: theirs.body });
        setSaved(theirs);
        setBaseContentHash(theirs.contentHash);
        setTheirs(null);
        setProblem(null);
    };

    const saveMyText = () => void save('save', changes, theirs?.contentHash);

    const discardKept = () => {
        setFields(companyDocumentFields(saved));
        setBaseContentHash(saved.contentHash);
        setIsFromEarlier(false);
    };

    const isKeptShown = isFromEarlier && isDirty;
    const isConflict = problem === 'conflict' && theirs !== null;
    const failedWith = problem === 'conflict' ? 'errorFailed' : problem;

    return (
        <form
            data-testid="company-document-editor"
            data-status={saved.status}
            className="flex flex-col gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                if (canSave) void save('save', changes);
            }}
        >
            {readRevision === undefined ? null : (
                <CompanyDocumentReadMark
                    documentId={saved.id}
                    revision={saved.revision ?? 1}
                    readRevision={readRevision}
                />
            )}
            <CompanyDocumentNotice testId="company-document-state">
                {t(companyDocumentState(saved))}
            </CompanyDocumentNotice>

            {isKeptShown ? (
                <CompanyDocumentNotice
                    testId="company-document-kept"
                    tone="warning"
                    actions={
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className={QUIET}
                            onClick={discardKept}
                        >
                            {t('discardKept')}
                        </Button>
                    }
                >
                    {t('kept')}
                </CompanyDocumentNotice>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
                <Input
                    label={t('titleLabel')}
                    data-testid="company-document-title"
                    dir="auto"
                    value={fields.title}
                    maxLength={COMPANY_DOCUMENT_LIMITS.title}
                    onChange={(event) => edit({ title: event.target.value })}
                />
                <CompanyDocumentTypeField
                    value={fields.class}
                    onChange={(type) => edit({ class: type })}
                />
            </div>
            <Textarea
                label={t('descriptionLabel')}
                dir="auto"
                rows={2}
                value={fields.description}
                maxLength={COMPANY_DOCUMENT_LIMITS.description}
                onChange={(event) => edit({ description: event.target.value })}
            />
            <MarkdownField
                id={textId}
                label={t('textLabel')}
                data-testid="company-document-text"
                value={fields.body}
                rows={TEXT_ROWS}
                placeholder={t('textPlaceholder')}
                onChange={(body) => edit({ body })}
            />

            {isConflict ? (
                <CompanyDocumentNotice
                    testId="company-document-conflict"
                    tone="warning"
                    role="alert"
                    actions={
                        <>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className={QUIET}
                                disabled={isBusy}
                                onClick={showTheirText}
                            >
                                {t('useTheirs')}
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className={QUIET}
                                disabled={isBusy}
                                onClick={saveMyText}
                            >
                                {t('saveMine')}
                            </Button>
                        </>
                    }
                >
                    {t('conflict')}
                </CompanyDocumentNotice>
            ) : null}
            {failedWith && !isConflict ? (
                <CompanyDocumentNotice
                    testId="company-document-problem"
                    tone="warning"
                    role="alert"
                >
                    {t(failedWith)}
                </CompanyDocumentNotice>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    type="submit"
                    variant={isDraft ? 'ghost' : 'primary'}
                    className={isDraft ? QUIET : undefined}
                    loading={step === 'save'}
                    disabled={!canSave}
                    data-testid="company-document-save"
                >
                    {t('save')}
                </Button>
                {isDraft ? (
                    <Button
                        type="button"
                        loading={step === 'publish'}
                        disabled={!canPublish}
                        data-testid="company-document-publish"
                        onClick={() => void save('publish', { ...changes, status: 'active' })}
                    >
                        {t('publish')}
                    </Button>
                ) : null}
                {done ? (
                    <span
                        role="status"
                        data-testid="company-document-saved"
                        className="text-sm text-emerald-700 dark:text-emerald-300"
                    >
                        {t(done)}
                    </span>
                ) : null}
                <div className="ms-auto flex flex-wrap items-center gap-2">
                    {isArchived ? (
                        <Button
                            type="button"
                            variant="ghost"
                            className={QUIET}
                            loading={step === 'restore'}
                            disabled={isBusy}
                            data-testid="company-document-restore"
                            onClick={() => void save('restore', { status: statusToRestore })}
                        >
                            <ArchiveRestore
                                className="h-4 w-4"
                                strokeWidth={1.5}
                                aria-hidden="true"
                            />
                            {t('restore')}
                        </Button>
                    ) : (
                        <Button
                            type="button"
                            variant="ghost"
                            className={QUIET}
                            disabled={isBusy}
                            data-testid="company-document-archive"
                            onClick={() => setConfirming('archive')}
                        >
                            <Archive className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                            {t('archive')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="ghost"
                        disabled={isBusy}
                        data-testid="company-document-delete"
                        onClick={() => setConfirming('delete')}
                    >
                        <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                        {t('delete')}
                    </Button>
                </div>
            </div>

            {confirming === 'archive' ? (
                <ConfirmDialog
                    testId="company-document-confirm-archive"
                    title={t('archiveTitle')}
                    body={t('archiveBody', { title: saved.title })}
                    confirmLabel={t('archive')}
                    busy={step === 'archive'}
                    onConfirm={() => void save('archive', { status: 'archived' })}
                    onCancel={() => setConfirming(null)}
                />
            ) : null}
            {confirming === 'delete' ? (
                <ConfirmDialog
                    testId="company-document-confirm-delete"
                    title={t('deleteTitle')}
                    body={t('deleteBody', { title: saved.title })}
                    confirmLabel={t('delete')}
                    danger
                    busy={step === 'delete'}
                    onConfirm={() => void remove()}
                    onCancel={() => setConfirming(null)}
                />
            ) : null}
        </form>
    );
}
