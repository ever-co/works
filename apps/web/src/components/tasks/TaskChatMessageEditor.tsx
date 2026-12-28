'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { editTaskChatAction, type EditTaskChatResult } from '@/app/actions/tasks';
import { MentionPicker } from '@/components/ai/conversations/MentionPicker';
import { Button } from '@/components/ui/button';
import type { TaskChatMessage } from '@/lib/api/tasks';
import { useTaskMentionPicker } from './use-task-mention-picker';

/** The API's cap for a chat message. */
const MAX_MESSAGE_LENGTH = 16384;

/** Your own message in the Task chat as a text field. What is typed stays until it is saved. */
export function TaskChatMessageEditor({
    message,
    isInTime,
    onClose,
    onEdited,
}: {
    message: TaskChatMessage;
    /** False once the time for a change is over. */
    isInTime: boolean;
    onClose: () => void;
    onEdited: (edited: TaskChatMessage) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.chatEdit');
    const [draft, setDraft] = useState(message.body);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const isSending = useRef(false);
    const fieldRef = useRef<HTMLTextAreaElement | null>(null);
    const problemId = useId();
    const mentions = useTaskMentionPicker({
        taskId: message.taskId,
        textareaRef: fieldRef,
        onInsert: setDraft,
        disabled: saving,
    });

    useEffect(() => {
        const field = fieldRef.current;
        if (!field) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
    }, []);

    const text = draft.trim();
    const timeOver = isInTime ? null : t('timeOver');
    // Once the time is over it is the reason of every refusal, and this sentence says what to do.
    const problem = timeOver ?? error;

    const save = async () => {
        if (!text || isSending.current) return;
        if (text === message.body.trim()) {
            onClose();
            return;
        }
        isSending.current = true;
        setSaving(true);
        setError(null);
        const result = await editTaskChatAction(message.id, text).catch((): EditTaskChatResult => ({
            ok: false,
            message: '',
        }));
        isSending.current = false;
        setSaving(false);
        if (!result.ok) {
            setError(result.message || t('saveFailed'));
            return;
        }
        onEdited(result.edited);
        onClose();
    };

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        void save();
    };

    return (
        <form onSubmit={handleSubmit} className="relative mt-1 space-y-2">
            <MentionPicker state={mentions} />
            <textarea
                ref={fieldRef}
                value={draft}
                onChange={(event) => {
                    setDraft(event.target.value);
                    setError(null);
                    mentions.update(event.target.value, event.target.selectionStart);
                }}
                onSelect={(event) => {
                    // Only typing opens the picker: a message may well end with a mention.
                    if (!mentions.open) return;
                    mentions.update(event.currentTarget.value, event.currentTarget.selectionStart);
                }}
                onKeyDown={(event) => mentions.handleKeyDown(event)}
                rows={3}
                maxLength={MAX_MESSAGE_LENGTH}
                readOnly={saving}
                aria-label={t('field')}
                aria-describedby={problem ? problemId : undefined}
                data-testid="task-chat-edit-field"
                className="w-full field-sizing-content rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-3 text-sm text-text dark:text-text-dark"
            />
            {problem && (
                <p id={problemId} className="text-xs text-danger" role="alert">
                    {problem}
                </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onClose}>
                    {t('cancel')}
                </Button>
                <Button type="submit" size="sm" loading={saving} disabled={!text}>
                    {t('save')}
                </Button>
            </div>
        </form>
    );
}
