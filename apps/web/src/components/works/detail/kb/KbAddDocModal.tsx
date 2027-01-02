'use client';

import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useState,
    type ChangeEvent,
    type KeyboardEvent,
} from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { KB_DOCUMENT_CLASSES, type KbDocumentClass } from '@ever-works/contracts';
import type { KbTagDto } from '@ever-works/contracts';

export interface KbAddDocResult {
    targetClass: KbDocumentClass;
    title: string;
    description: string;
    tags: string[];
}

interface KbAddDocModalProps {
    workId: string;
    initialClass?: KbDocumentClass;
    /** Pre-fills the title, for a card that already says what the document is. */
    initialTitle?: string;
    onConfirm: (result: KbAddDocResult) => void;
    onCancel: () => void;
    /**
     * Test seam: skip the network fetch + use the provided tag list.
     * Production code leaves this undefined so the modal fetches lazily.
     */
    initialTags?: KbTagDto[];
    /** When true, the confirm button shows the busy label + disables interaction. */
    busy?: boolean;
    /** Optional inline error surfaced under the form footer. */
    error?: string | null;
}

/**
 * EW-641 KB workbench follow-up — "Create a new document" modal.
 *
 * Uses the shared `Dialog` like the upload dialog of the same workbench
 * (`UploadClassificationModal`), so Escape, a click outside, the focus
 * trap and scrolling on a phone behave the same in both. Differs in two
 * ways:
 *
 *  - It collects a single `title` + (optional) `description` for one
 *    new doc, not per-file titles. The title is required; the confirm
 *    button is disabled until it has content.
 *  - There is no file list — the user lands in the Tiptap editor on the
 *    new path.
 *
 * Tag chip + autocomplete behaviour is copy-equivalent to the
 * classify-modal UX so operators don't have to relearn the input.
 *
 * Selectors locked for tests and operator screen-reader paths:
 *  - `data-testid="kb-add-doc-modal"` (dialog wrapper)
 *  - `data-testid="kb-add-doc-class"` (class select)
 *  - `data-testid="kb-add-doc-title"` (title input)
 *  - `data-testid="kb-add-doc-description"` (description textarea)
 *  - `data-testid="kb-add-doc-tag-input"` (tag chip input)
 *  - `data-testid="kb-add-doc-tag-suggestion"` (autocomplete option)
 *  - `data-testid="kb-add-doc-tag-chip"` (selected tag)
 *  - `data-testid="kb-add-doc-confirm"` (Create document button)
 *  - `data-testid="kb-add-doc-cancel"` (Cancel button)
 */
export function KbAddDocModal({
    workId,
    initialClass,
    initialTitle = '',
    onConfirm,
    onCancel,
    initialTags,
    busy = false,
    error = null,
}: KbAddDocModalProps) {
    const t = useTranslations('dashboard.workDetail.kb.addDoc');
    const tClassify = useTranslations('dashboard.workDetail.kb.classify');
    const tClasses = useTranslations('dashboard.workDetail.kb.classes');
    const fieldId = useId();
    const [targetClass, setTargetClass] = useState<KbDocumentClass>(initialClass ?? 'freeform');
    const [title, setTitle] = useState(initialTitle);
    const [description, setDescription] = useState('');
    const [tags, setTags] = useState<string[]>([]);
    const [tagInput, setTagInput] = useState('');
    const [allTags, setAllTags] = useState<KbTagDto[]>(initialTags ?? []);
    const [tagsFailed, setTagsFailed] = useState(false);

    // Fetch existing Work tags for autocomplete (same endpoint
    // `KbClassifyModal` uses).
    useEffect(() => {
        if (initialTags !== undefined) return;
        let cancelled = false;
        // Security: encode workId to prevent URL corruption if value ever contains special chars
        // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
        fetch(`/api/works/${encodeURIComponent(workId)}/kb/tags`, { credentials: 'same-origin' })
            .then(async (res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return (await res.json()) as KbTagDto[];
            })
            .then((rows) => {
                if (cancelled) return;
                setAllTags(rows);
            })
            .catch(() => {
                if (cancelled) return;
                setTagsFailed(true);
            });
        return () => {
            cancelled = true;
        };
    }, [workId, initialTags]);

    const suggestions = useMemo(() => {
        const query = tagInput.trim().toLowerCase();
        if (query.length === 0) return [] as KbTagDto[];
        const selected = new Set(tags.map((tag) => tag.toLowerCase()));
        return allTags
            .filter(
                (tag) =>
                    !selected.has(tag.slug.toLowerCase()) &&
                    !selected.has(tag.name.toLowerCase()) &&
                    (tag.slug.toLowerCase().includes(query) ||
                        tag.name.toLowerCase().includes(query)),
            )
            .slice(0, 8);
    }, [tagInput, allTags, tags]);

    const addTag = useCallback((raw: string) => {
        const value = raw.trim();
        if (value.length === 0) return;
        setTags((prev) => (prev.includes(value) ? prev : [...prev, value]));
        setTagInput('');
    }, []);

    const onTagKeyDown = useCallback(
        (event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                addTag(tagInput);
            } else if (event.key === 'Backspace' && tagInput.length === 0 && tags.length > 0) {
                setTags((prev) => prev.slice(0, -1));
            }
        },
        [tagInput, tags.length, addTag],
    );

    const removeTag = useCallback((value: string) => {
        setTags((prev) => prev.filter((tag) => tag !== value));
    }, []);

    const trimmedTitle = title.trim();
    const canSubmit = !busy && trimmedTitle.length > 0;

    const onConfirmClick = useCallback(() => {
        if (!canSubmit) return;
        onConfirm({
            targetClass,
            title: trimmedTitle,
            description: description.trim(),
            tags,
        });
    }, [canSubmit, onConfirm, targetClass, trimmedTitle, description, tags]);

    const onOpenChange = (open: boolean) => {
        const mayClose = !open && !busy;
        if (mayClose) onCancel();
    };

    return (
        <Dialog open onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl">
                <DialogHeader>
                    <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </DialogTitle>
                    <DialogDescription>{t('subtitle')}</DialogDescription>
                </DialogHeader>

                <div data-testid="kb-add-doc-modal" className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                        <label
                            htmlFor={`${fieldId}-class`}
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('classLabel')}
                        </label>
                        <select
                            id={`${fieldId}-class`}
                            data-testid="kb-add-doc-class"
                            value={targetClass}
                            onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                                setTargetClass(event.target.value as KbDocumentClass)
                            }
                            disabled={busy}
                            className={cn(
                                'rounded-md border border-border dark:border-border-dark',
                                'bg-card-secondary dark:bg-card-primary-dark/40 px-2 py-1.5 text-sm',
                            )}
                        >
                            {KB_DOCUMENT_CLASSES.map((cls) => (
                                <option key={cls} value={cls}>
                                    {tClasses(cls)}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="flex flex-col gap-1">
                        <label
                            htmlFor={`${fieldId}-title`}
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('titleLabel')}
                        </label>
                        <input
                            id={`${fieldId}-title`}
                            type="text"
                            data-testid="kb-add-doc-title"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            placeholder={t('titlePlaceholder')}
                            autoFocus
                            data-autofocus
                            disabled={busy}
                            className={cn(
                                'rounded-md border border-border dark:border-border-dark',
                                'bg-card-secondary dark:bg-card-primary-dark/40 px-2 py-1.5 text-sm',
                            )}
                        />
                    </div>

                    <div className="flex flex-col gap-1">
                        <label
                            htmlFor={`${fieldId}-description`}
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('descriptionLabel')}
                        </label>
                        <textarea
                            id={`${fieldId}-description`}
                            data-testid="kb-add-doc-description"
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            rows={2}
                            disabled={busy}
                            className={cn(
                                'rounded-md border border-border dark:border-border-dark',
                                'bg-card-secondary dark:bg-card-primary-dark/40 px-2 py-1.5 text-sm',
                            )}
                        />
                    </div>

                    <div className="flex flex-col gap-1">
                        <label
                            htmlFor={`${fieldId}-tags`}
                            className="text-xs font-medium text-text dark:text-text-dark"
                        >
                            {t('tagsLabel')}
                        </label>
                        <div
                            className={cn(
                                'flex flex-wrap items-center gap-1.5 rounded-md border',
                                'border-border dark:border-border-dark',
                                'bg-card-secondary dark:bg-card-primary-dark/40 px-2 py-1.5 text-sm',
                            )}
                        >
                            {tags.map((tag) => (
                                <span
                                    key={tag}
                                    data-testid="kb-add-doc-tag-chip"
                                    className={cn(
                                        'inline-flex items-center gap-1 rounded-full',
                                        'bg-primary/10 text-primary px-2 py-0.5 text-xs',
                                    )}
                                >
                                    {tag}
                                    <button
                                        type="button"
                                        onClick={() => removeTag(tag)}
                                        aria-label={tClassify('removeTag', { tag })}
                                        disabled={busy}
                                        className="text-primary/70 hover:text-primary"
                                    >
                                        ×
                                    </button>
                                </span>
                            ))}
                            <input
                                id={`${fieldId}-tags`}
                                data-testid="kb-add-doc-tag-input"
                                value={tagInput}
                                onChange={(event) => setTagInput(event.target.value)}
                                onKeyDown={onTagKeyDown}
                                placeholder={t('tagsPlaceholder')}
                                disabled={busy}
                                className="min-w-[6rem] flex-1 bg-transparent outline-none"
                            />
                        </div>
                        {suggestions.length > 0 ? (
                            <ul
                                data-testid="kb-add-doc-tag-suggestions"
                                className={cn(
                                    'mt-1 max-h-32 overflow-auto rounded-md border',
                                    'border-border dark:border-border-dark bg-card text-sm shadow',
                                )}
                            >
                                {suggestions.map((tag) => (
                                    <li key={tag.id}>
                                        <button
                                            type="button"
                                            data-testid="kb-add-doc-tag-suggestion"
                                            data-tag-slug={tag.slug}
                                            onClick={() => addTag(tag.slug)}
                                            className={cn(
                                                'flex w-full items-center gap-2 px-2 py-1 text-start',
                                                'hover:bg-card-hover dark:hover:bg-card-primary-dark/40',
                                            )}
                                        >
                                            <span>{tag.name}</span>
                                            <span className="text-xs text-text-muted">
                                                {tag.slug}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        {tagsFailed ? (
                            <p className="text-xs text-amber-700 dark:text-amber-300">
                                {tClassify('tagsFetchFailed')}
                            </p>
                        ) : null}
                    </div>
                </div>

                {error ? (
                    <p
                        role="alert"
                        data-testid="kb-add-doc-error"
                        className="mt-3 text-xs text-red-600 dark:text-red-400"
                    >
                        {error}
                    </p>
                ) : null}

                <DialogFooter>
                    <Button
                        type="button"
                        data-testid="kb-add-doc-cancel"
                        onClick={onCancel}
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                    >
                        {t('cancel')}
                    </Button>
                    <Button
                        type="button"
                        data-testid="kb-add-doc-confirm"
                        onClick={onConfirmClick}
                        size="sm"
                        disabled={!canSubmit}
                    >
                        {busy ? t('errorBusy') : t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
