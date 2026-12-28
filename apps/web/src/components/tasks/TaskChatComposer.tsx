'use client';

import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ClipboardEvent,
    type DragEvent,
    type FormEvent,
} from 'react';
import { useTranslations } from 'next-intl';
import { postTaskChatAction } from '@/app/actions/tasks';
import {
    ChatAttachButton,
    ChatAttachmentChips,
    filesFromDataTransfer,
    useChatAttachments,
    type ChatAttachment,
} from '@/components/ai/ChatAttachments';
import { MentionPicker } from '@/components/ai/conversations/MentionPicker';
// Skills feature — invocation slugs. Task chat is the surface whose
// messages run through `AgentRunService` with kind='chat', which is
// where a leading `/<invocation-slug>` is resolved server-side; the
// popup is the discovery affordance for it.
import { SlashCommandPopup, useSlashCommands } from '@/components/skills/SlashCommandAutocomplete';
import { Button } from '@/components/ui/button';
import type { SentTaskChatFile, TaskChatMessage } from '@/lib/api/tasks';
import { UploadError, uploadWorkFile } from '@/lib/api/uploads';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { cn } from '@/lib/utils/cn';
import { useTaskMentionPicker } from './use-task-mention-picker';

/** The API's chat body cap. */
const MAX_MESSAGE_LENGTH = 16384;

function carriesFiles(transfer: DataTransfer): boolean {
    return Array.from(transfer.types).includes('Files');
}

function storedFiles(items: readonly ChatAttachment[]): SentTaskChatFile[] {
    return items.flatMap((item) => {
        if (!item.uploadId || item.error) return [];
        return [{ uploadId: item.uploadId, filename: item.displayName }];
    });
}

function sendMessage(
    taskId: string,
    text: string,
    files: SentTaskChatFile[],
): Promise<TaskChatMessage> {
    if (files.length === 0) return postTaskChatAction(taskId, text);
    return postTaskChatAction(taskId, text, files);
}

/** The files of the next message, stored with the Work of the Task. */
function useFilesOfWork(workId: string | null) {
    const upload = useCallback(
        async (file: File, onProgress: (percent: number) => void) => {
            if (!workId) throw new UploadError('The Task has no Work', 0, 'rejected');
            return uploadWorkFile(workId, file, { onProgress });
        },
        [workId],
    );
    // The API says what is too large: a Work takes larger files than the person's own uploads.
    const attachments = useChatAttachments({ upload, maxBytes: Infinity });

    // A message takes only files of the Task's current Work.
    const { items, addFiles, clear } = attachments;
    const storedIn = useRef(workId);
    useEffect(() => {
        if (storedIn.current === workId) return;
        storedIn.current = workId;
        if (items.length === 0) return;
        clear();
        if (workId) addFiles(items.map((item) => item.file));
    }, [workId, items, clear, addFiles]);

    return attachments;
}

/** Why files were refused. The chip of a file has the reason only as a tooltip, which a phone never shows. */
function RefusedFiles({ items }: { items: readonly ChatAttachment[] }) {
    const refused = items.filter((item) => item.error);
    if (refused.length === 0) return null;
    return (
        <div role="alert" data-testid="task-chat-refused-files" className="space-y-1">
            {refused.map((item) => (
                <p key={item.localId} className="text-xs text-danger break-words">
                    <span dir="auto" className="font-medium">
                        {item.displayName}
                    </span>{' '}
                    {item.error}
                </p>
            ))}
        </div>
    );
}

/** Writes a message into the chat of a Task. Its text and files stay until it is sent. */
export function TaskChatComposer({
    taskId,
    workId,
    onSent,
}: {
    taskId: string;
    workId: string | null;
    onSent: (message: TaskChatMessage) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.detail');
    const tFiles = useTranslations('dashboard.tasksPage.chatFiles');
    const [draft, setDraft] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [needsWork, setNeedsWork] = useState(false);
    const [dragging, setDragging] = useState(false);
    const isSending = useRef(false);
    const fieldRef = useRef<HTMLTextAreaElement | null>(null);
    const { items, addFiles, remove, clear, uploading } = useFilesOfWork(workId);

    // Skills feature — `/slug` completions for the chat draft.
    const slash = useSlashCommands({
        value: draft,
        onChange: setDraft,
        disabled: sending,
        inputRef: fieldRef,
    });
    const mentions = useTaskMentionPicker({
        taskId,
        textareaRef: fieldRef,
        onInsert: setDraft,
        disabled: sending,
    });

    const text = draft.trim();
    const files = storedFiles(items);
    const hasContent = text.length > 0 || files.length > 0;
    const canSend = hasContent && !uploading && !sending;

    const takeFiles = (picked: File[]) => {
        if (picked.length === 0 || isSending.current) return;
        setNeedsWork(!workId);
        if (workId) addFiles(picked);
    };

    const send = async () => {
        if (!canSend || isSending.current) return;
        isSending.current = true;
        setSending(true);
        setError(null);
        try {
            const message = await sendMessage(taskId, text, files);
            onSent(message);
            setDraft('');
            mentions.update('', 0);
            clear();
        } catch (err) {
            setError(readableErrorMessage(err, t('postFailed')));
        } finally {
            isSending.current = false;
            setSending(false);
        }
    };

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        void send();
    };

    const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
        const pasted = filesFromDataTransfer(event.clipboardData);
        const hasPastedText = event.clipboardData.getData('text/plain').length > 0;
        // A spreadsheet puts a picture of the cells next to their text: the text is what is meant.
        if (pasted.length === 0 || hasPastedText) return;
        event.preventDefault();
        takeFiles(pasted);
    };

    const handleDragOver = (event: DragEvent) => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        setDragging(true);
    };

    const handleDragLeave = (event: DragEvent) => {
        const isStillInside = event.currentTarget.contains(event.relatedTarget as Node | null);
        if (!isStillInside) setDragging(false);
    };

    const handleDrop = (event: DragEvent) => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        setDragging(false);
        takeFiles(filesFromDataTransfer(event.dataTransfer));
    };

    const showsDropHint = dragging && workId !== null;
    const showsNeedsWork = needsWork && workId === null;

    return (
        <form
            onSubmit={handleSubmit}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            data-testid="task-chat-composer"
            className="relative mt-5 pt-4 border-t border-border/40 dark:border-border-dark/40 space-y-2"
        >
            <SlashCommandPopup state={slash} />
            <MentionPicker state={mentions} />
            <textarea
                ref={fieldRef}
                value={draft}
                onChange={(e) => {
                    setDraft(e.target.value);
                    mentions.update(e.target.value, e.target.selectionStart);
                }}
                onSelect={(e) =>
                    mentions.update(e.currentTarget.value, e.currentTarget.selectionStart)
                }
                onKeyDown={(e) => {
                    if (mentions.handleKeyDown(e)) return;
                    slash.handleKeyDown(e);
                }}
                onPaste={handlePaste}
                readOnly={sending}
                maxLength={MAX_MESSAGE_LENGTH}
                rows={3}
                placeholder={t('draftPlaceholder')}
                className={cn(
                    'w-full rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-3 text-sm text-text dark:text-text-dark',
                    showsDropHint && 'border-primary dark:border-primary',
                )}
            />
            <ChatAttachmentChips items={items} onRemove={remove} />
            <RefusedFiles items={items} />
            {showsNeedsWork && (
                <p className="text-xs text-text-muted" role="status">
                    {t('attachmentsWorkOnly')}
                </p>
            )}
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
            <div className="flex items-center justify-end gap-2">
                {workId && (
                    <div className="me-auto flex min-w-0 items-center gap-2">
                        <ChatAttachButton
                            onFiles={(picked) => takeFiles(Array.from(picked))}
                            disabled={sending}
                        />
                        {showsDropHint && (
                            <span className="truncate text-xs text-primary">
                                {tFiles('dropHere')}
                            </span>
                        )}
                    </div>
                )}
                <Button type="submit" size="sm" loading={sending} disabled={!canSend}>
                    {t('post')}
                </Button>
            </div>
        </form>
    );
}
