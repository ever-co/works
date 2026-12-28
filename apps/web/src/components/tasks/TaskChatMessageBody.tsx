'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Pencil } from 'lucide-react';
import type { TaskChatMessage } from '@/lib/api/tasks';
import { useIsBefore } from '@/lib/hooks/use-is-before';
import { TaskChatMessageEditor } from './TaskChatMessageEditor';
import { TaskChatMessageText } from './TaskChatMessageText';

/** The API takes a change of a message for this long after it was sent. */
const EDIT_WINDOW_MS = 5 * 60_000;

/** A platform post is written from our own copy, so its stored text is nobody's to change. */
function isWrittenBy(message: TaskChatMessage, personId: string | null): boolean {
    if (personId === null || message.messageKey) return false;
    return message.authorType === 'user' && message.authorId === personId;
}

/** The text of one message in the Task chat. Its author can change it while the API allows it. */
export function TaskChatMessageBody({
    message,
    meId,
    onEdited,
}: {
    message: TaskChatMessage;
    meId: string | null;
    onEdited: (edited: TaskChatMessage) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.chatEdit');
    const isInTime = useIsBefore(Date.parse(message.createdAt) + EDIT_WINDOW_MS);
    const [isEditing, setIsEditing] = useState(false);
    const openerRef = useRef<HTMLButtonElement | null>(null);
    const wasEditing = useRef(false);

    useEffect(() => {
        const hasClosed = wasEditing.current && !isEditing;
        wasEditing.current = isEditing;
        if (hasClosed) openerRef.current?.focus();
    }, [isEditing]);

    if (isEditing) {
        return (
            <TaskChatMessageEditor
                message={message}
                isInTime={isInTime}
                onClose={() => setIsEditing(false)}
                onEdited={onEdited}
            />
        );
    }

    const canEdit = isInTime && isWrittenBy(message, meId);
    const hasText = Boolean(message.body || message.messageKey);

    return (
        <>
            {hasText && (
                <p className="text-sm text-text dark:text-text-dark mt-1 whitespace-pre-wrap">
                    {/* APW-08 T54 — a keyed post in the reader's locale; else the body. */}
                    <TaskChatMessageText message={message} />
                </p>
            )}
            {canEdit && (
                <button
                    ref={openerRef}
                    type="button"
                    onClick={() => setIsEditing(true)}
                    title={t('hint')}
                    data-testid="task-chat-edit"
                    className="mt-1 inline-flex items-center gap-1 rounded py-1 text-[11px] text-text-muted transition-colors hover:text-primary"
                >
                    <Pencil className="size-3 shrink-0" aria-hidden />
                    {t('action')}
                </button>
            )}
        </>
    );
}
