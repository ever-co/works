import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskChatMessage } from '@/lib/api/tasks';

const postTaskChatAction = vi.hoisted(() => vi.fn());
const uploadWorkFile = vi.hoisted(() => vi.fn());

vi.mock('next-intl', () => ({
    useTranslations: (area: string) => (key: string) => `${area}.${key}`,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({}), Link: () => null }));
vi.mock('@/app/actions/tasks', () => ({
    postTaskChatAction,
    listTaskMentionCandidatesAction: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/app/actions/dashboard/conversations', () => ({ listMentionCandidates: vi.fn() }));
vi.mock('@/components/skills/SlashCommandAutocomplete', () => ({
    SlashCommandPopup: () => null,
    useSlashCommands: () => ({ handleKeyDown: vi.fn() }),
}));
vi.mock('@/lib/api/uploads', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/api/uploads')>()),
    uploadWorkFile,
}));

import { UploadError } from '@/lib/api/uploads';
import { TaskChatComposer } from './TaskChatComposer';

const TEXTS = 'dashboard.tasksPage.detail';
const prices = new File(['Basic 10'], 'prices.pdf', { type: 'application/pdf' });
const screenshot = new File(['png-'], 'image.png', { type: 'image/png' });

function dropped(...files: File[]) {
    return { dataTransfer: { types: ['Files'], files, items: [] } };
}

function renderComposer(workId: string | null = 'work-1') {
    const onSent = vi.fn();
    const chat = (work: string | null) => (
        <TaskChatComposer taskId="t1" workId={work} onSent={onSent} />
    );
    const { rerender } = render(chat(workId));
    return {
        onSent,
        moveTo: (work: string | null) => rerender(chat(work)),
        form: screen.getByTestId('task-chat-composer'),
        field: screen.getByPlaceholderText(`${TEXTS}.draftPlaceholder`) as HTMLTextAreaElement,
        send: screen.getByRole('button', { name: `${TEXTS}.post` }) as HTMLButtonElement,
    };
}

describe('TaskChatComposer', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        URL.createObjectURL = vi.fn(() => 'blob:picture');
        URL.revokeObjectURL = vi.fn();
        uploadWorkFile.mockImplementation(async (workId: string, file: File) => ({
            id: `${workId}-${file.name}`,
            url: `/api/works/${workId}/kb/uploads/${file.name}/download`,
            mimeType: file.type,
        }));
        postTaskChatAction.mockResolvedValue({ id: 'm-1' } as TaskChatMessage);
    });

    it('sends the picked, dropped and pasted files with the text, then starts afresh', async () => {
        const { form, field, send, onSent } = renderComposer();

        fireEvent.change(screen.getByTestId('chat-attachment-input'), {
            target: { files: [prices] },
        });
        fireEvent.drop(form, dropped(new File(['a'], 'notes.txt', { type: 'text/plain' })));
        fireEvent.paste(field, {
            clipboardData: { files: [screenshot], items: [], getData: () => '' },
        });
        fireEvent.change(field, { target: { value: 'The new prices' } });
        await waitFor(() => expect(send.disabled).toBe(false));
        fireEvent.click(send);

        await waitFor(() => expect(onSent).toHaveBeenCalledWith({ id: 'm-1' }));
        expect(postTaskChatAction).toHaveBeenCalledWith('t1', 'The new prices', [
            { uploadId: 'work-1-prices.pdf', filename: 'prices.pdf' },
            { uploadId: 'work-1-notes.txt', filename: 'notes.txt' },
            { uploadId: 'work-1-image.png', filename: 'image.png' },
        ]);
        expect(field.value).toBe('');
        expect(screen.queryByTestId('chat-attachment-chip')).toBeNull();
    });

    it('sends a file without a text, and a text without files as before', async () => {
        const { form, field, send } = renderComposer();
        expect(send.disabled).toBe(true);

        fireEvent.drop(form, dropped(prices));
        await waitFor(() => expect(send.disabled).toBe(false));
        fireEvent.click(send);
        const file = { uploadId: 'work-1-prices.pdf', filename: 'prices.pdf' };
        await waitFor(() => expect(postTaskChatAction).toHaveBeenCalledWith('t1', '', [file]));

        await waitFor(() => expect(screen.queryByTestId('chat-attachment-chip')).toBeNull());
        fireEvent.change(field, { target: { value: 'Thanks' } });
        fireEvent.click(send);
        await waitFor(() => expect(postTaskChatAction).toHaveBeenLastCalledWith('t1', 'Thanks'));
    });

    it('says why a file was refused and never sends it', async () => {
        const refusal = 'This type of file cannot be stored.';
        uploadWorkFile.mockRejectedValueOnce(new UploadError(refusal, 415));
        const { form, field, send } = renderComposer();

        fireEvent.drop(form, dropped(prices));
        const chip = await screen.findByTestId('chat-attachment-chip');
        await waitFor(() => expect(chip.title).toBe(refusal));
        expect(screen.getByRole('alert').textContent).toBe(`prices.pdf ${refusal}`);
        expect(send.disabled).toBe(true);

        fireEvent.change(field, { target: { value: 'The file did not go through' } });
        fireEvent.click(send);
        await waitFor(() =>
            expect(postTaskChatAction).toHaveBeenCalledWith('t1', 'The file did not go through'),
        );
    });

    it('keeps the text and the files when the message could not be sent', async () => {
        postTaskChatAction.mockRejectedValueOnce(new Error('Minified React error #441'));
        const { form, field, send, onSent } = renderComposer();
        fireEvent.drop(form, dropped(prices));
        fireEvent.change(field, { target: { value: 'The new prices' } });
        await waitFor(() => expect(send.disabled).toBe(false));

        fireEvent.click(send);

        expect((await screen.findByRole('alert')).textContent).toBe(`${TEXTS}.postFailed`);
        expect(onSent).not.toHaveBeenCalled();
        expect(field.value).toBe('The new prices');
        expect(screen.getByTestId('chat-attachment-chip').title).toBe('prices.pdf');
        await waitFor(() => expect(send.disabled).toBe(false));
    });

    it('offers no files on a Task without a Work, and says what to do when one is dropped', () => {
        const { form } = renderComposer(null);

        expect(screen.queryByTestId('chat-attachment-button')).toBeNull();
        fireEvent.drop(form, dropped(prices));

        expect(screen.getByRole('status').textContent).toBe(`${TEXTS}.attachmentsWorkOnly`);
        expect(uploadWorkFile).not.toHaveBeenCalled();
    });

    it('stores the waiting files with the new Work when the Task moves', async () => {
        const { form, send, moveTo } = renderComposer();
        fireEvent.drop(form, dropped(prices));
        await waitFor(() => expect(send.disabled).toBe(false));

        moveTo('work-2');

        await waitFor(() =>
            expect(uploadWorkFile).toHaveBeenLastCalledWith('work-2', prices, expect.anything()),
        );
        await waitFor(() => expect(send.disabled).toBe(false));
        fireEvent.click(send);
        await waitFor(() =>
            expect(postTaskChatAction).toHaveBeenCalledWith('t1', '', [
                { uploadId: 'work-2-prices.pdf', filename: 'prices.pdf' },
            ]),
        );
    });

    it('leaves pasted text to the field, also when a picture of it comes along', () => {
        const { field } = renderComposer();

        const isLeftAlone = fireEvent.paste(field, {
            clipboardData: { files: [screenshot], items: [], getData: () => 'Basic\t10' },
        });

        expect(isLeftAlone).toBe(true);
        expect(uploadWorkFile).not.toHaveBeenCalled();
    });
});
