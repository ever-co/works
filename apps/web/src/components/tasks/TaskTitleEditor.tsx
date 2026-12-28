'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Pencil } from 'lucide-react';
import { saveTaskDetailsAction } from '@/app/actions/tasks';
import { Button } from '@/components/ui/button';
import type { Task } from '@/lib/api/tasks';
import { useTaskSave } from './use-task-save';

/** The API's cap for a title. */
const MAX_TITLE_LENGTH = 200;
const ERROR_ID = 'task-title-error';

/** The title of the Task page. Its owner edits it in place, everybody else reads it. */
export function TaskTitleEditor({
    task,
    canEdit,
    onSaved,
}: {
    task: Task;
    canEdit: boolean;
    onSaved?: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.edit');
    const tDetail = useTranslations('dashboard.tasksPage.detail');
    const { latest, saving, error, setError, save } = useTaskSave(task, t('saveFailed'));
    /** `null` while the title is only read. */
    const [draft, setDraft] = useState<string | null>(null);
    const isEditing = draft !== null;
    const openerRef = useRef<HTMLButtonElement | null>(null);
    const wasEditing = useRef(false);

    useEffect(() => {
        const hasClosed = wasEditing.current && !isEditing;
        wasEditing.current = isEditing;
        if (hasClosed) openerRef.current?.focus();
    }, [isEditing]);

    const close = () => {
        setDraft(null);
        setError(null);
    };

    const saveDraft = async () => {
        // A title is one line: a line break pasted into the field becomes a space.
        const title = (draft ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
        if (!title) {
            setError(t('titleEmpty'));
            return;
        }
        if (title === latest.title) {
            close();
            return;
        }
        const isSaved = await save(() => saveTaskDetailsAction(task.id, { title }));
        if (!isSaved) return;
        setDraft(null);
        onSaved?.();
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        // Enter and Escape belong to the input method while it is composing a word.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            void saveDraft();
            return;
        }
        if (event.key === 'Escape' && !saving) {
            event.preventDefault();
            close();
        }
    };

    if (!isEditing) {
        return (
            <div
                data-title={latest.title}
                className="min-w-0 flex-[999_1_auto] text-2xl font-semibold leading-tight before:invisible before:block before:h-0 before:max-w-[22rem] before:overflow-hidden before:whitespace-nowrap before:content-[attr(data-title)]"
            >
                <h1 className="w-0 min-w-full text-text dark:text-text-dark">
                    {canEdit ? (
                        <button
                            ref={openerRef}
                            type="button"
                            title={t('editTitle')}
                            onClick={() => setDraft(latest.title)}
                            className="w-full cursor-text rounded text-start wrap-break-word transition-colors hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 dark:focus-visible:ring-white/20"
                        >
                            {latest.title}
                            <Pencil
                                className="ms-2 inline-block size-4 align-baseline text-text-muted"
                                aria-hidden
                            />
                        </button>
                    ) : (
                        latest.title
                    )}
                </h1>
            </div>
        );
    }

    return (
        <form
            className="min-w-0 flex-[999_1_22rem] space-y-2"
            onSubmit={(event) => {
                event.preventDefault();
                void saveDraft();
            }}
        >
            <textarea
                value={draft}
                onChange={(event) => {
                    setDraft(event.target.value);
                    setError(null);
                }}
                onKeyDown={handleKeyDown}
                onFocus={(event) => {
                    const end = event.currentTarget.value.length;
                    event.currentTarget.setSelectionRange(end, end);
                }}
                autoFocus
                rows={2}
                maxLength={MAX_TITLE_LENGTH}
                readOnly={saving}
                aria-label={t('titleField')}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? ERROR_ID : undefined}
                className="block w-full resize-none field-sizing-content rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark px-3 py-2 text-xl font-semibold leading-tight text-text dark:text-text-dark"
            />
            {error && (
                <p id={ERROR_ID} className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" loading={saving}>
                    {tDetail('save')}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={close}>
                    {tDetail('cancel')}
                </Button>
            </div>
        </form>
    );
}
