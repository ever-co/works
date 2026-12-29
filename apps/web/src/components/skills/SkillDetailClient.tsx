'use client';

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { fitsContentRun, type SkillCaptureStatus } from '@ever-works/contracts';
import {
    ArrowLeft,
    Bot,
    Briefcase,
    Building2,
    FileText,
    Lightbulb,
    Link2,
    Paperclip,
    Plus,
    Slash,
    Sparkles,
    Target,
    Trash2,
    Upload,
    type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Select } from '@/components/ui/select';
import {
    attachedPlaces,
    extraRow,
    isReadByContentRuns,
    missingUse,
    rowIdsForContentUse,
    withContentUse,
    withoutExtraRow,
    withPlaceRestored,
    type AttachedPlace,
} from '@/components/skills/attached-places';
import { ContentUseBox } from '@/components/skills/ContentUseBox';
import { SkillMarkdownEditor } from '@/components/skills/SkillMarkdownEditor';
import { SkillBindingTargetPicker } from '@/components/skills/SkillBindingTargetPicker';
import { SkillReadinessPanel } from '@/components/skills/SkillReadinessPanel';
import { SkillReviewBanner, isSkillWritten } from '@/components/skills/SkillReviewBanner';
import { SkillUpdateNotice } from '@/components/skills/SkillUpdateNotice';
import { useBindingTargetNames } from '@/components/skills/use-binding-target-names';
import { Link, useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { browserApiFetch } from '@/lib/api/browser-api';
import type {
    Skill,
    SkillBinding,
    SkillBindingTargetType,
    SkillFile,
    SkillFileKind,
} from '@/lib/api/skills';
import {
    attachSkillAction,
    deleteBindingAction,
    deleteSkillAction,
    deleteSkillFileAction,
    saveSkillCommandAction,
    updateBindingAction,
    updateSkillAction,
    type SkillCommandRefusal,
} from '@/app/actions/skills';
import { useFailedAnswerText } from '@/lib/hooks/use-failed-answer-text';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import { sizeText } from '@/lib/utils/size-text';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

const AUTOSAVE_DELAY_MS = 800;

/** What the API takes for an empty priority, with its `@Max`. */
const DEFAULT_PRIORITY = 100;
const MIN_PRIORITY = 1;
const MAX_PRIORITY = 1000;

/** The number to save when the person adds the Skill before leaving the field. */
function allowedPriority(typed: number | null): number {
    const priority = typed ?? DEFAULT_PRIORITY;
    return Math.min(MAX_PRIORITY, Math.max(MIN_PRIORITY, priority));
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 9.4 client.
 *
 * Sectioned scroll: header → body editor → bindings list + add
 * form → danger zone (delete). The body is a Write/Preview markdown
 * editor: a plain textarea with 800ms autosave + error banner, plus
 * a rendered preview tab reusing the shared lazy-loaded
 * MarkdownPreview. Tiptap upgrade arrives once the shared KbEditor
 * toolbar is extracted (same posture as the Agent Instructions
 * editor at Phase 5.6).
 */
export function SkillDetailClient({
    skill,
    initialBindings,
    initialFiles = [],
    captureStatus = null,
}: {
    skill: Skill;
    initialBindings: SkillBinding[];
    initialFiles?: SkillFile[];
    /** Where the draft stands, for a Skill that waits for a review. */
    captureStatus?: SkillCaptureStatus | null;
}) {
    const t = useTranslations('dashboard.skillsPage.detail');
    const OwnerTypeIcon = TARGET_TYPE_ICONS[skill.ownerType];
    const awaitsReview = skill.reviewState === 'proposed';
    const isWritten = !awaitsReview || isSkillWritten(captureStatus);

    return (
        <div className="max-w-screen-2xl mx-auto p-6 space-y-6">
            {/* Navigation consolidation: the catalog lives on the Agents tab
                (`/agents#skills`) — `/skills` only redirects there now. */}
            <Link
                href={ROUTES.DASHBOARD_AGENTS_SKILLS}
                className="inline-flex items-center gap-1.5 text-sm text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark transition-colors"
            >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                {t('backToSkills')}
            </Link>
            <header className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-6">
                <div className="flex items-start gap-4">
                    <div className="shrink-0 w-12 h-12 rounded-xl bg-success/10 border border-success/20 flex items-center justify-center">
                        <Sparkles className="w-5 h-5 text-success" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h1
                                dir="auto"
                                className="text-xl font-semibold text-text dark:text-text-dark truncate"
                                title={skill.title}
                            >
                                {skill.title}
                            </h1>
                            <span className="text-xs font-mono text-text-muted dark:text-text-muted-dark bg-surface-secondary dark:bg-surface-secondary-dark px-1.5 py-0.5 rounded">
                                v{skill.version}
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                                <OwnerTypeIcon className="w-3 h-3" />
                                {t(skill.ownerType)}
                            </span>
                        </div>
                        {skill.description && (
                            <p
                                dir="auto"
                                className="text-sm text-text-secondary dark:text-text-secondary-dark mt-2 leading-relaxed"
                            >
                                {skill.description}
                            </p>
                        )}
                        <p className="text-xs font-mono text-text-muted dark:text-text-muted-dark mt-2">
                            {skill.slug}
                        </p>
                    </div>
                </div>
            </header>

            {awaitsReview ? (
                <SkillReviewBanner
                    skill={skill}
                    isAttached={initialBindings.length > 0}
                    initialStatus={captureStatus}
                />
            ) : null}
            {/* A draft that is still being written has nothing to edit yet. */}
            {isWritten ? (
                <>
                    {/* Skills shelf — readiness, requirements and provenance, added
                        above every pre-existing section; nothing below moves. */}
                    <SkillUpdateNotice skill={skill} />
                    <SkillReadinessPanel key={skill.reviewState ?? 'live'} skill={skill} />
                    <InvocationSlugSection skill={skill} />
                    {/* The key starts the editor again with the new text after an update from the
                        catalog. Without it the next keystroke would save the old text over it. */}
                    <BodyEditor key={skill.sourceCatalogVersion} skill={skill} />
                    <FilesSection skillId={skill.id} initialFiles={initialFiles} />
                    <BindingsPanel
                        skillId={skill.id}
                        initialBindings={initialBindings}
                        isTooLongForContent={!fitsContentRun(skill.instructionsMd)}
                    />
                </>
            ) : null}
            <DangerZone skillId={skill.id} />
        </div>
    );
}

function BodyEditor({ skill }: { skill: Skill }) {
    const t = useTranslations('dashboard.skillsPage.detail');
    const [body, setBody] = useState(skill.instructionsMd);
    const [status, setStatus] = useState<SaveStatus>('idle');
    const [error, setError] = useState<string | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const dirty = body !== skill.instructionsMd;

    async function persist(next: string) {
        setStatus('saving');
        setError(null);
        try {
            await updateSkillAction(skill.id, { instructionsMd: next });
            setStatus('saved');
        } catch (err) {
            // The heading already says that the save failed, so this line is only for a reason.
            setError(readableErrorMessage(err, ''));
            setStatus('error');
        }
    }

    useEffect(() => {
        if (!dirty) return;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            void persist(body);
        }, AUTOSAVE_DELAY_MS);
        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [body]);

    return (
        <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-3">
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
            <SkillMarkdownEditor
                value={body}
                onChange={(e) => setBody(e.target.value)}
                idPrefix="skill-body"
                label={
                    <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                        <FileText className="w-4 h-4 text-success" />
                        {t('instructions')}
                    </h2>
                }
                headerExtra={
                    <span className="text-[11px] text-text-muted" aria-live="polite">
                        {status === 'saving' && t('body.saving')}
                        {status === 'saved' && t('body.saved')}
                        {status === 'error' && (
                            <span className="text-danger">{t('body.saveFailed')}</span>
                        )}
                    </span>
                }
            />
        </section>
    );
}

/**
 * Skill files feature — "Invocation Slug" section. One input with a
 * literal `/` prefix chip; saving with an empty value clears the
 * command. The page says in its own words why a command was refused.
 */
function InvocationSlugSection({ skill }: { skill: Skill }) {
    const t = useTranslations('dashboard.skillsPage.detail.invocation');
    const [value, setValue] = useState(skill.invocationSlug ?? '');
    const [saved, setSaved] = useState(skill.invocationSlug ?? '');
    const [pending, startTransition] = useTransition();
    const [status, setStatus] = useState<SaveStatus>('idle');
    const [error, setError] = useState<string | null>(null);

    const normalized = value.trim().replace(/^\//, '').toLowerCase();
    const dirty = normalized !== saved;

    const refusalText = (reason: SkillCommandRefusal): string => {
        if (reason === 'invalid') return t('commandInvalid');
        return t('commandTaken', { command: isolateLeftToRight(`/${normalized}`) });
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        if (!dirty) return;
        setError(null);
        setStatus('saving');
        startTransition(() => {
            void (async () => {
                try {
                    const command = normalized === '' ? null : normalized;
                    const result = await saveSkillCommandAction(skill.id, command);
                    if (!result.success) {
                        setError(refusalText(result.reason));
                        setStatus('error');
                        return;
                    }
                    const next = result.invocationSlug ?? '';
                    setSaved(next);
                    setValue(next);
                    setStatus('saved');
                } catch (err) {
                    setError(readableErrorMessage(err, t('saveFailed')));
                    setStatus('error');
                }
            })();
        });
    };

    return (
        <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-3">
            <div className="flex items-center gap-2">
                <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <Slash className="w-4 h-4 text-primary" />
                    {t('title')}
                </h2>
                {saved && (
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                        /{saved}
                    </span>
                )}
                <span className="text-[11px] text-text-muted" aria-live="polite">
                    {status === 'saving' && t('saving')}
                    {status === 'saved' && t('savedNote')}
                </span>
            </div>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {t('helper')}
            </p>
            <form onSubmit={handleSave} className="flex items-center gap-2">
                <div dir="ltr" className="relative flex-1 max-w-xs">
                    <span
                        aria-hidden="true"
                        className="absolute start-2 top-1/2 -translate-y-1/2 text-xs font-mono text-text-muted pointer-events-none"
                    >
                        /
                    </span>
                    <Input
                        id="skill-invocation-slug"
                        variant="form"
                        type="text"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        placeholder={t('placeholder')}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={64}
                        className="h-8 ps-5 pe-2 text-xs font-mono"
                        data-testid="skill-invocation-slug"
                    />
                </div>
                <Button type="submit" size="sm" disabled={pending || !dirty}>
                    {pending ? t('saving') : t('save')}
                </Button>
            </form>
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}

const FILE_KINDS: SkillFileKind[] = ['script', 'reference', 'config', 'asset'];

/**
 * Mirrors `MAX_FILES_PER_SKILL` in `@ever-works/agent/skills` — that
 * package is server-only, so the client keeps its own copy purely to
 * disable the button early. The API is what actually enforces the cap.
 */
const MAX_SKILL_FILES = 20;

function formatFileSize(sizeBytes: number, locale: string): string {
    if (sizeBytes >= 1024 * 1024) return sizeText(sizeBytes / (1024 * 1024), 'MB', locale, 1);
    if (sizeBytes >= 1024) return sizeText(sizeBytes / 1024, 'KB', locale, 1);
    return sizeText(sizeBytes, 'B', locale);
}

function defaultKindForFilename(filename: string): SkillFileKind {
    const ext = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';
    if (['py', 'sh', 'js', 'ts', 'mjs', 'cjs', 'rb', 'ps1', 'bash'].includes(ext)) return 'script';
    if (['md', 'markdown', 'txt', 'pdf', 'rst'].includes(ext)) return 'reference';
    if (['json', 'yml', 'yaml', 'toml', 'ini', 'env', 'xml'].includes(ext)) return 'config';
    return 'asset';
}

const KIND_BADGE_CLASS: Record<SkillFileKind, string> = {
    script: 'bg-warning/10 text-warning border-warning/20',
    reference: 'bg-info/10 text-info border-info/20',
    config: 'bg-primary/10 text-primary border-primary/20',
    asset: 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark border-border/40 dark:border-border-dark/40',
};

/**
 * Skill files feature — "Files" section. Companion files (scripts /
 * references / configs / assets) upload through the uploads spine via
 * the `/api/skills/:id/files` proxy route; the kind defaults by
 * extension and can be overridden with the picker before upload.
 */
function FilesSection({ skillId, initialFiles }: { skillId: string; initialFiles: SkillFile[] }) {
    const t = useTranslations('dashboard.skillsPage.detail.files');
    const locale = useLocale();
    const failedAnswerText = useFailedAnswerText();
    const [files, setFiles] = useState(initialFiles);
    const [kindOverride, setKindOverride] = useState<'' | SkillFileKind>('');
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const atCapacity = files.length >= MAX_SKILL_FILES;

    const handlePicked = (picked: FileList | null) => {
        const file = picked?.[0];
        if (!file) return;
        setError(null);
        setUploading(true);
        void (async () => {
            try {
                const form = new FormData();
                form.append('file', file, file.name);
                const kind = kindOverride || defaultKindForFilename(file.name);
                form.append('kind', kind);
                const res = await browserApiFetch(
                    `/api/skills/${encodeURIComponent(skillId)}/files`,
                    { method: 'POST', body: form },
                );
                const body: unknown = await res.json().catch(() => null);
                if (!res.ok) {
                    const answer = { status: res.status, body };
                    setError(failedAnswerText(answer, { fallback: t('uploadFailed') }));
                    return;
                }
                setFiles((prev) => [...prev, body as SkillFile]);
                setKindOverride('');
            } catch (err) {
                setError(readableErrorMessage(err, t('uploadFailed')));
            } finally {
                setUploading(false);
                if (inputRef.current) inputRef.current.value = '';
            }
        })();
    };

    const handleDelete = (fileId: string) => {
        const before = files;
        setFiles((prev) => prev.filter((f) => f.id !== fileId));
        void (async () => {
            try {
                await deleteSkillFileAction(skillId, fileId);
            } catch (err) {
                setFiles(before);
                setError(readableErrorMessage(err, t('deleteFailed')));
            }
        })();
    };

    // Drop target covers the whole card, so a file can be dragged onto
    // the list as well as the empty state. `dragenter`/`dragover` must
    // both preventDefault or the browser navigates to the dropped file.
    const onDragOver = (e: React.DragEvent) => {
        if (uploading || atCapacity) return;
        e.preventDefault();
        setDragging(true);
    };
    const onDragLeave = (e: React.DragEvent) => {
        // Ignore bubbling leaves from children still inside the card.
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragging(false);
    };
    const onDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setDragging(false);
        if (uploading || atCapacity) return;
        handlePicked(e.dataTransfer?.files ?? null);
    };

    return (
        <section
            onDragEnter={onDragOver}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            data-testid="skill-files-dropzone"
            className={`rounded-xl border bg-card dark:bg-card-primary-dark p-5 space-y-3 transition-colors ${
                dragging
                    ? 'border-primary ring-2 ring-primary/30'
                    : 'border-border/60 dark:border-border-dark/60'
            }`}
        >
            <div className="flex items-center gap-2">
                <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-warning" />
                    {t('title')}
                </h2>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark">
                    {files.length}
                </span>
            </div>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {t('helper')}
            </p>
            {files.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/60 dark:border-border-dark/60 px-4 py-6 text-center">
                    <p className="text-xs text-text-muted">{t('empty')}</p>
                </div>
            ) : (
                <ul className="space-y-2" data-testid="skill-files-list">
                    {files.map((f) => (
                        <li
                            key={f.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-border/40 dark:border-border-dark/40 bg-surface-secondary/30 dark:bg-surface-secondary-dark/30 px-3 py-2 text-xs"
                        >
                            <span className="flex items-center gap-2 min-w-0 flex-wrap">
                                <span
                                    dir="auto"
                                    className="font-mono text-[11px] text-text dark:text-text-dark truncate"
                                >
                                    {f.filename}
                                </span>
                                <span
                                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border ${KIND_BADGE_CLASS[f.kind]}`}
                                >
                                    {t(`kind.${f.kind}`)}
                                </span>
                                <span className="text-[11px] text-text-muted">
                                    {formatFileSize(f.sizeBytes, locale)}
                                </span>
                            </span>
                            <button
                                type="button"
                                onClick={() => handleDelete(f.id)}
                                className="shrink-0 p-1.5 rounded-md text-text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                                aria-label={t('remove')}
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="pt-3 border-t border-border/40 dark:border-border-dark/40 flex items-center gap-2 flex-wrap">
                <input
                    ref={inputRef}
                    type="file"
                    className="sr-only"
                    id="skill-file-input"
                    onChange={(e) => handlePicked(e.target.files)}
                />
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={uploading || atCapacity}
                    onClick={() => inputRef.current?.click()}
                    className="gap-1.5"
                >
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? t('uploading') : t('upload')}
                </Button>
                <label
                    htmlFor="skill-file-kind"
                    className="text-[11px] text-text-secondary dark:text-text-secondary-dark"
                >
                    {t('kindLabel')}
                </label>
                <Select
                    id="skill-file-kind"
                    size="xs"
                    value={kindOverride}
                    onValueChange={(v) => setKindOverride(v as '' | SkillFileKind)}
                    className="w-36"
                >
                    <option value="">{t('kindAuto')}</option>
                    {FILE_KINDS.map((k) => (
                        <option key={k} value={k}>
                            {t(`kind.${k}`)}
                        </option>
                    ))}
                </Select>
                <span className="text-[11px] text-text-muted">{t('limits')}</span>
            </div>
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}

// Icon per binding target type — badges stay neutral (surface tokens) so the
// panel reads calmly next to the colored priority/injection pills.
const TARGET_TYPE_ICONS: Record<SkillBindingTargetType, LucideIcon> = {
    tenant: Building2,
    agent: Bot,
    work: Briefcase,
    mission: Target,
    idea: Lightbulb,
};

/** The same icons for the "Bind to" field, which draws the one of the chosen type itself. */
const BIND_TO_ICONS: Record<string, ReactNode> = Object.fromEntries(
    Object.entries(TARGET_TYPE_ICONS).map(([targetType, TypeIcon]) => [
        targetType,
        <TypeIcon
            key={targetType}
            className="w-3.5 h-3.5 text-text-muted dark:text-text-muted-dark"
        />,
    ]),
);

function BindingsPanel({
    skillId,
    initialBindings,
    isTooLongForContent,
}: {
    skillId: string;
    initialBindings: SkillBinding[];
    isTooLongForContent: boolean;
}) {
    const t = useTranslations('dashboard.skillsPage.detail');
    const tNumbers = useTranslations('dashboard.plugins');
    const [bindings, setBindings] = useState(initialBindings);
    // A repair above attaches the Skill too, and the page is then read again.
    useEffect(() => setBindings(initialBindings), [initialBindings]);
    const [targetType, setTargetType] = useState<SkillBindingTargetType>('tenant');
    const [targetId, setTargetId] = useState('');
    const [priority, setPriority] = useState<FieldNumber>(DEFAULT_PRIORITY);
    const [isForContent, setIsForContent] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const handleAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (targetType !== 'tenant' && !targetId.trim()) {
            setError(t('targetRequired'));
            return;
        }
        if (priority instanceof UnreadableNumber) {
            setError(tNumbers('wholeNumbersNeeded', { fields: t('priority') }));
            return;
        }
        setError(null);
        const input: Parameters<typeof attachSkillAction>[1] = {
            targetType,
            targetId: targetType === 'tenant' ? null : targetId.trim(),
            priority: allowedPriority(priority),
        };
        if (isForContent && isReadByContentRuns(targetType)) input.injectIntoGenerator = true;
        startTransition(async () => {
            try {
                const result = await attachSkillAction(skillId, input);
                if (!result.success) {
                    setError(t('alreadyAttached'));
                    return;
                }
                // The page may have been read again by now, with the new binding in it.
                setBindings((prev) => [
                    ...prev.filter((b) => b.id !== result.binding.id),
                    result.binding,
                ]);
                setTargetId('');
            } catch (err) {
                setError(readableErrorMessage(err, t('bindFailed')));
            }
        });
    };

    const handleDelete = (place: AttachedPlace) => {
        const ids = place.rows.map((row) => row.id);
        const removed = new Set<string>();
        const before = bindings;
        setBindings((prev) => prev.filter((b) => !ids.includes(b.id)));
        void (async () => {
            try {
                for (const id of ids) {
                    await deleteBindingAction(id);
                    removed.add(id);
                }
            } catch (err) {
                setBindings(before.filter((b) => !removed.has(b.id)));
                setError(readableErrorMessage(err, t('unbindFailed')));
            }
        })();
    };

    /** Shows the change at once, and the state before when it could not be saved. */
    const changePlace = async (
        place: AttachedPlace,
        changed: SkillBinding[],
        save: () => Promise<void>,
    ) => {
        setBusyId(place.binding.id);
        setError(null);
        setBindings(changed);
        try {
            await save();
        } catch (err) {
            setBindings((current) => withPlaceRestored(current, place));
            setError(readableErrorMessage(err, t('bindingChangeFailed')));
        } finally {
            setBusyId(null);
        }
    };

    const handleContentUse = (place: AttachedPlace, isUsed: boolean) => {
        const ids = rowIdsForContentUse(place, isUsed);
        void changePlace(place, withContentUse(bindings, ids, isUsed), async () => {
            for (const id of ids) await updateBindingAction(id, { injectIntoGenerator: isUsed });
        });
    };

    const handleRemoveOne = (place: AttachedPlace) => {
        const use = missingUse(place);
        void changePlace(place, withoutExtraRow(bindings, place), async () => {
            if (use) await updateBindingAction(place.binding.id, use);
            await deleteBindingAction(extraRow(place).id);
        });
    };

    const places = useMemo(() => attachedPlaces(bindings), [bindings]);
    const targetNames = useBindingTargetNames(bindings);

    return (
        // `id` is the anchor of links to the bindings.
        <section
            id="skill-bindings"
            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-3 scroll-mt-6"
        >
            <div className="flex items-center gap-2">
                <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-info" />
                    {t('bindings')}
                </h2>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark">
                    {places.length}
                </span>
            </div>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {t('bindingHelper')}
            </p>
            {places.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/60 dark:border-border-dark/60 px-4 py-6 text-center">
                    <p className="text-xs text-text-muted">{t('noBindings')}</p>
                </div>
            ) : (
                <ul className="space-y-2">
                    {places.map((place) => {
                        const b = place.binding;
                        const isBusy = busyId === b.id;
                        const isContentUseOffered = isReadByContentRuns(b.targetType);
                        const isTwice = place.rows.length > 1;
                        const TypeIcon = TARGET_TYPE_ICONS[b.targetType];
                        return (
                            <li
                                key={b.id}
                                className="space-y-2 rounded-lg border border-border/40 dark:border-border-dark/40 bg-surface-secondary/30 dark:bg-surface-secondary-dark/30 px-3 py-2 text-xs"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <span className="flex items-center gap-2 min-w-0 flex-wrap">
                                        <span className="inline-flex items-center gap-1 uppercase tracking-wide text-[10px] font-medium px-1.5 py-0.5 rounded-md border border-border/40 dark:border-border-dark/40 bg-card dark:bg-card-primary-dark text-text-secondary dark:text-text-secondary-dark">
                                            <TypeIcon className="w-3 h-3" />
                                            {t(b.targetType)}
                                        </span>
                                        {b.targetId && (
                                            <BindingTargetLabel
                                                name={targetNames.get(b.targetId)}
                                                targetId={b.targetId}
                                            />
                                        )}
                                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-info/10 text-info border border-info/20">
                                            {t('priority')} {b.priority}
                                        </span>
                                        {!b.injectIntoAgent && (
                                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-warning/10 text-warning border border-warning/20">
                                                {t('agentOff')}
                                            </span>
                                        )}
                                        {b.injectIntoGenerator && (
                                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-success/10 text-success border border-success/20">
                                                {t('generatorOn')}
                                            </span>
                                        )}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(place)}
                                        disabled={isBusy}
                                        className="shrink-0 p-1.5 rounded-md text-text-muted hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-50"
                                        aria-label={t('removeBinding')}
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                                {isContentUseOffered && (
                                    <ContentUseBox
                                        checked={b.injectIntoGenerator}
                                        disabled={isBusy}
                                        isTooLong={isTooLongForContent}
                                        onChange={(isUsed) => handleContentUse(place, isUsed)}
                                    />
                                )}
                                {isTwice && (
                                    <div className="flex flex-wrap items-center gap-2 text-text-secondary dark:text-text-secondary-dark">
                                        <span>
                                            {t('attachedTimes', { count: place.rows.length })}
                                        </span>
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => handleRemoveOne(place)}
                                            disabled={isBusy}
                                        >
                                            {t('removeOne')}
                                        </Button>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            <div className="pt-3 border-t border-border/40 dark:border-border-dark/40 space-y-2">
                <h3 className="text-xs font-medium text-text dark:text-text-dark">
                    {t('addBindingTitle')}
                </h3>
                <form
                    onSubmit={handleAdd}
                    className="grid grid-cols-1 @md/main:grid-cols-[auto_1fr_auto_auto] gap-2 items-end"
                >
                    <div>
                        <label
                            htmlFor="skill-binding-target-type"
                            className="block text-[11px] text-text-secondary dark:text-text-secondary-dark mb-1"
                        >
                            {t('targetType')}
                        </label>
                        <Select
                            id="skill-binding-target-type"
                            size="xs"
                            value={targetType}
                            onValueChange={(v) => setTargetType(v as SkillBindingTargetType)}
                            iconMap={BIND_TO_ICONS}
                            className="w-40"
                        >
                            <option value="tenant" data-icon="tenant">
                                {t('tenant')}
                            </option>
                            <option value="agent" data-icon="agent">
                                {t('agent')}
                            </option>
                            <option value="work" data-icon="work">
                                {t('work')}
                            </option>
                            <option value="mission" data-icon="mission">
                                {t('mission')}
                            </option>
                            <option value="idea" data-icon="idea">
                                {t('idea')}
                            </option>
                        </Select>
                    </div>
                    <div>
                        {/* Tenant scope renders a static readout (no input), so only
                            reference the picker input's id when one exists. */}
                        <label
                            htmlFor={targetType === 'tenant' ? undefined : 'skill-binding-target'}
                            className="block text-[11px] text-text-secondary dark:text-text-secondary-dark mb-1"
                        >
                            {t('target')}
                        </label>
                        <SkillBindingTargetPicker
                            targetType={targetType}
                            value={targetId}
                            onChange={setTargetId}
                        />
                    </div>
                    <div>
                        <label
                            htmlFor="skill-binding-priority"
                            className="block text-[11px] text-text-secondary dark:text-text-secondary-dark mb-1"
                        >
                            {t('priority')}
                        </label>
                        <div className="w-24">
                            <NumberInput
                                id="skill-binding-priority"
                                variant="form"
                                value={priority}
                                onChange={setPriority}
                                min={MIN_PRIORITY}
                                max={MAX_PRIORITY}
                                isWhole
                                staysInside
                                placeholder={String(DEFAULT_PRIORITY)}
                                className="h-8 px-2 pe-8 rtl:pr-2 text-xs"
                            />
                        </div>
                    </div>
                    <Button type="submit" size="sm" disabled={pending}>
                        <Plus className="w-3.5 h-3.5 me-1" />
                        {pending ? t('adding') : t('add')}
                    </Button>
                    {isReadByContentRuns(targetType) && (
                        <div className="@md/main:col-span-4">
                            <ContentUseBox
                                checked={isForContent}
                                disabled={pending}
                                isTooLong={isTooLongForContent}
                                onChange={setIsForContent}
                            />
                        </div>
                    )}
                </form>
            </div>
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}

/** A target's name reads in the text font; only the short id of a target without a name is code. */
function BindingTargetLabel({ name, targetId }: { name: string | undefined; targetId: string }) {
    if (name) {
        return (
            <span dir="auto" className="text-[11px] text-text-muted">
                {name}
            </span>
        );
    }
    return (
        <span dir="auto" className="font-mono text-[11px] text-text-muted">
            {`${targetId.slice(0, 8)}…`}
        </span>
    );
}

function DangerZone({ skillId }: { skillId: string }) {
    const t = useTranslations('dashboard.skillsPage.detail.danger');
    const [confirming, setConfirming] = useState(false);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    // Review-fix I14: use next-intl router so the post-delete redirect
    // preserves the user's locale prefix (`/fr/skills/abc` previously
    // bounced to `/skills` losing locale + triggering a hard reload).
    const router = useRouter();

    const handleDelete = () => {
        setError(null);
        startTransition(() => {
            void (async () => {
                try {
                    await deleteSkillAction(skillId);
                    // Navigation consolidation: back to the catalog, which is
                    // now the Skills block on the Agents tab.
                    router.push(ROUTES.DASHBOARD_AGENTS_SKILLS);
                } catch (err) {
                    setError(readableErrorMessage(err, t('failed')));
                    setConfirming(false);
                }
            })();
        });
    };

    return (
        <section className="rounded-xl border border-danger/30 bg-danger/5 p-5 space-y-3">
            <h2 className="text-sm font-medium text-danger">{t('title')}</h2>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">{t('body')}</p>
            {confirming ? (
                <div className="flex items-center gap-2">
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirming(false)}
                        disabled={pending}
                    >
                        {t('cancel')}
                    </Button>
                    <Button size="sm" variant="danger" onClick={handleDelete} disabled={pending}>
                        {pending ? '…' : t('confirm')}
                    </Button>
                </div>
            ) : (
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirming(true)}
                    className="text-danger dark:text-danger"
                >
                    {t('delete')}
                </Button>
            )}
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}
