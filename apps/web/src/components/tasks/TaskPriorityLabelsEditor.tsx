'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { changeTaskLabelsAction, saveTaskDetailsAction } from '@/app/actions/tasks';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { Task, TaskPriority } from '@/lib/api/tasks';
import { TASK_PRIORITY_PRESENTATION } from '@/lib/task-priorities/catalog';
import {
    hasTaskLabel,
    hasTooLongTaskLabel,
    MAX_TASK_LABEL_LENGTH,
    taskLabelsAfter,
    typedTaskLabels,
    type TaskLabelChange,
} from '@/lib/tasks/task-labels.shared';
import { useTaskSave } from './use-task-save';

const PRIORITIES: readonly TaskPriority[] = ['p0', 'p1', 'p2', 'p3', 'p4'];

interface TaskFieldProps {
    task: Task;
    canEdit: boolean;
}

function FieldError({ text }: { text: string | null }) {
    if (!text) return null;
    return (
        <p className="mt-1 text-[11px] text-danger" role="alert">
            {text}
        </p>
    );
}

/** The priority in the Details panel: a picker for the owner, plain text for everybody else. */
export function TaskPriorityField({ task, canEdit }: TaskFieldProps) {
    const t = useTranslations('dashboard.tasksPage.edit');
    const tDetail = useTranslations('dashboard.tasksPage.detail');
    const tPriority = useTranslations('dashboard.tasksPage.priority');
    const { latest, saving, error, save } = useTaskSave(task, t('saveFailed'));
    /** The choice on its way to the API. A refusal brings the old priority back. */
    const [chosen, setChosen] = useState<TaskPriority | null>(null);

    if (!canEdit) {
        const look = TASK_PRIORITY_PRESENTATION[latest.priority];
        return (
            <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${look.tone}`}>
                <span className={`w-2 h-2 rounded-full ${look.dot}`} />
                {tPriority(latest.priority)}
            </span>
        );
    }

    const change = async (priority: TaskPriority) => {
        if (priority === latest.priority) return;
        setChosen(priority);
        await save(() => saveTaskDetailsAction(task.id, { priority }));
        setChosen(null);
    };

    return (
        <div aria-busy={saving}>
            <Select
                value={chosen ?? latest.priority}
                onValueChange={(value) => void change(value as TaskPriority)}
                disabled={saving}
                size="xs"
                aria-label={tDetail('priority')}
                data-testid="task-detail-priority"
            >
                {PRIORITIES.map((priority) => (
                    <option
                        key={priority}
                        value={priority}
                        data-dot={TASK_PRIORITY_PRESENTATION[priority].dot}
                    >
                        {tPriority(priority)}
                    </option>
                ))}
            </Select>
            <FieldError text={error} />
        </div>
    );
}

function labelsToShow(saved: readonly string[], pending: TaskLabelChange | null) {
    if (!pending) return saved;
    return taskLabelsAfter(saved, pending) ?? [];
}

const CHIP =
    'inline-flex max-w-full items-center rounded bg-surface-secondary dark:bg-surface-secondary-dark text-[10px] text-text-secondary dark:text-text-secondary-dark';

/** The labels in the Details panel. Its owner adds and removes them, everybody else reads them. */
export function TaskLabelsField({ task, canEdit }: TaskFieldProps) {
    const t = useTranslations('dashboard.tasksPage.edit');
    const tNewTask = useTranslations('dashboard.tasksPage.newDialog');
    const { latest, saving, error, setError, save } = useTaskSave(task, t('saveFailed'));
    /** The change on its way to the API. A refusal brings the old labels back. */
    const [pending, setPending] = useState<TaskLabelChange | null>(null);
    const [draft, setDraft] = useState('');
    const inputRef = useRef<HTMLInputElement | null>(null);
    const tooLongId = useId();
    const isTooLong = hasTooLongTaskLabel(draft);

    const saved = latest.labels ?? [];
    const shown = labelsToShow(saved, pending);

    const change = async (labelChange: TaskLabelChange): Promise<boolean> => {
        setPending(labelChange);
        const isSaved = await save(() => changeTaskLabelsAction(task.id, labelChange));
        setPending(null);
        return isSaved;
    };

    const add = async () => {
        const typed = typedTaskLabels(draft);
        if (typed.length === 0 || saving) return;
        const missing = typed.filter((label) => !hasTaskLabel(saved, label));
        if (missing.length === 0) {
            setError(t('labelExists', { label: typed[0] }));
            return;
        }
        const isSaved = await change({ add: missing, remove: [] });
        if (isSaved) setDraft('');
    };

    const remove = async (label: string) => {
        // The button leaves with its label, so the keyboard goes on in the field below.
        inputRef.current?.focus();
        await change({ add: [], remove: [label] });
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // Enter belongs to the input method while it is composing a word.
        if (event.nativeEvent.isComposing) return;
        if (event.key !== 'Enter') return;
        event.preventDefault();
        void add();
    };

    return (
        <div aria-busy={saving} data-testid="task-detail-labels">
            {shown.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                    {shown.map((label) => (
                        <li key={label} className={CHIP}>
                            <span dir="auto" className="min-w-0 px-1.5 py-0.5 break-words">
                                {label}
                            </span>
                            {canEdit && (
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void remove(label)}
                                    aria-label={t('removeLabel', { label })}
                                    title={t('removeLabel', { label })}
                                    className="grid size-6 shrink-0 place-items-center rounded text-text-muted transition-colors hover:text-danger disabled:opacity-50"
                                >
                                    <X className="size-3" aria-hidden />
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {shown.length === 0 && !canEdit && <span className="text-xs text-text-muted">—</span>}
            {canEdit && (
                <div className="mt-1.5 flex items-center gap-1.5 first:mt-0">
                    <input
                        ref={inputRef}
                        type="text"
                        value={draft}
                        onChange={(event) => {
                            setDraft(event.target.value);
                            setError(null);
                        }}
                        onKeyDown={handleKeyDown}
                        readOnly={saving}
                        placeholder={t('addLabel')}
                        aria-label={t('addLabel')}
                        aria-describedby={isTooLong ? tooLongId : undefined}
                        className="h-8 w-0 min-w-0 flex-1 rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark px-2 text-xs text-text dark:text-text-dark"
                    />
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={saving}
                        disabled={draft.trim() === ''}
                        onClick={() => void add()}
                    >
                        {t('add')}
                    </Button>
                </div>
            )}
            {isTooLong && (
                <p id={tooLongId} className="mt-1 text-[11px] text-warning">
                    {tNewTask('labelsTooLong', { max: MAX_TASK_LABEL_LENGTH })}
                </p>
            )}
            <FieldError text={error} />
        </div>
    );
}
