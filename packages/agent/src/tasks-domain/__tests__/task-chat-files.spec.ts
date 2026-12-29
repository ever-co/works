import { BadRequestException } from '@nestjs/common';
import { toTaskCommentDto } from '../../domain-events/domain-event-snapshots';
import type { TaskChatMessage } from '../../entities/task-chat-message.entity';
import { attachedFilesBlock } from '../../utils/attached-files';
import { TaskChatService } from '../task-chat.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const PRICES = 'aaaaaaaa-0000-4000-8000-000000000001';
const GONE = 'aaaaaaaa-0000-4000-8000-000000000002';
const SCOUT = 'agent-scout';

describe('TaskChatService with files', () => {
    const task: { id: string; userId: string; workId: string | null } = {
        id: 'task-1',
        userId: 'clara',
        workId: 'work-1',
    };
    const pricesUpload = {
        id: PRICES,
        workId: 'work-1',
        originalFilename: 'first-name.pdf',
        mimeType: 'application/pdf',
        fileSize: '2048',
    };
    const opened = {
        filename: 'prices.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
    };
    let stored: any[];
    let uploads: any;
    let steering: any;
    let runs: any;
    let answers: any;

    beforeEach(() => {
        task.workId = 'work-1';
        stored = [];
        uploads = {
            findByIds: jest.fn(async (workId: string, ids: string[]) =>
                [pricesUpload].filter((row) => row.workId === workId && ids.includes(row.id)),
            ),
        };
        steering = { steer: jest.fn(async () => ({ dispatched: 'injected' })) };
        runs = { findInFlightForTaskAgent: jest.fn(async () => ({ id: 'run-1' })) };
        answers = {
            answerParkedQuestion: jest.fn(async () => ({ answered: false, delivered: false })),
        };
    });

    function makeService(): TaskChatService {
        const messages = {
            create: jest.fn(async (row: any) => {
                const saved = { id: `m-${stored.length + 1}`, createdAt: new Date(), ...row };
                stored.push(saved);
                return saved;
            }),
            findByTaskId: jest.fn(async () => stored),
            findNewestByTaskId: jest.fn(async (_task: string, limit: number) =>
                stored.slice(-limit),
            ),
            findNewestWithAttachments: jest.fn(async () =>
                stored.filter((row) => row.attachments).reverse(),
            ),
        };
        return new TaskChatService(
            { findByIdAndUser: jest.fn(async () => task) } as any,
            messages as any,
            { add: jest.fn() } as any,
            undefined, // activityLog
            runs,
            { enqueue: jest.fn(async () => ({ runId: 'job-1' })) } as any,
            steering,
            undefined, // dispatchGate
            undefined, // domainEvents
            undefined, // accessPolicy
            undefined, // missionRows
            answers,
            undefined, // users
            undefined, // agents
            undefined, // mentionPeople
            undefined, // notifications
            uploads,
        );
    }

    function send(
        service: TaskChatService,
        body: string,
        attachments?: Array<{ uploadId: string; filename?: string }>,
    ) {
        return service.post(
            'clara',
            {
                taskId: 'task-1',
                authorType: 'user',
                authorId: 'clara',
                body,
                attachments,
                answersParkedQuestion: true,
            },
            { ownedAgentSlugs: new Map([['scout', SCOUT]]) },
        );
    }

    it('stores a file under the name it was sent with and lists it with what can be shown', async () => {
        const service = makeService();
        const file = { uploadId: PRICES, filename: 'prices.pdf' };

        const posted = await send(service, 'The new prices', [file]);
        const listed = await service.list('clara', 'task-1');

        expect(stored[0].attachments).toEqual([file]);
        const shown = {
            ...opened,
            uploadId: PRICES,
            url: `/api/works/work-1/kb/uploads/${PRICES}/download`,
        };
        expect(posted.attachments).toEqual([shown]);
        expect(listed[0].attachments).toEqual([shown]);
    });

    it('refuses a file that is not one of the Work of the Task and stores nothing', async () => {
        const service = makeService();

        const sending = send(service, 'Look at this', [{ uploadId: GONE }]);

        await expect(sending).rejects.toBeInstanceOf(BadRequestException);
        expect(stored).toEqual([]);
    });

    it('keeps an id sent to a Task without a Work, but shows and opens nothing of it', async () => {
        task.workId = null;
        const service = makeService();

        const posted = await send(service, 'Look at this', [{ uploadId: PRICES }]);

        expect(posted.attachments).toEqual([{ uploadId: PRICES }]);
        expect(await service.listChatUploads('clara', 'task-1')).toEqual([]);
        expect(uploads.findByIds).not.toHaveBeenCalled();
    });

    it('names a file that is no longer there to the Agent next to one it can open', async () => {
        const service = makeService();
        await send(service, 'Two lists', [{ uploadId: PRICES, filename: 'prices.pdf' }]);
        stored[0].attachments.push({ uploadId: GONE, filename: 'old-prices.pdf' });

        const [message] = await service.list('clara', 'task-1');
        const block = attachedFilesBlock(message.attachments);

        expect(block).toContain('- prices.pdf (application/pdf, 2048 bytes)');
        expect(block).toContain('- old-prices.pdf\n');
    });

    it('takes a file without a text, and tells other apps its name', async () => {
        const service = makeService();

        await send(service, '', [{ uploadId: PRICES, filename: 'prices.pdf' }]);

        expect(stored[0].body).toBe('');
        expect(toTaskCommentDto(stored[0] as TaskChatMessage).body).toBe('prices.pdf');
        await expect(send(service, '  ')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lists the files a run may open, newest first, each once', async () => {
        const service = makeService();
        await send(service, 'First', [{ uploadId: PRICES, filename: 'prices.pdf' }]);
        await send(service, 'Again', [{ uploadId: PRICES, filename: 'prices.pdf' }]);
        await send(service, 'Renamed', [{ uploadId: PRICES, filename: 'prices-may.pdf' }]);
        stored.push({ id: 'm-4', attachments: [{ uploadId: GONE }], createdAt: new Date() });

        const files = await service.listChatUploads('clara', 'task-1');

        expect(files.map((file) => [file.attachmentId, file.filename])).toEqual([
            ['m-3/1', 'prices-may.pdf'],
            ['m-2/1', 'prices.pdf'],
        ]);
        expect(files[1]).toMatchObject({ ...opened, uploadId: PRICES, workId: 'work-1' });
    });

    it('tells the running Agent and the one that asked about the files', async () => {
        const service = makeService();

        await send(service, '@scout use these', [{ uploadId: PRICES, filename: 'prices.pdf' }]);
        await new Promise((resolve) => setImmediate(resolve));

        const attachedFiles = [expect.objectContaining(opened)];
        expect(answers.answerParkedQuestion).toHaveBeenCalledWith(
            expect.objectContaining({ text: '@scout use these', attachedFiles }),
        );
        expect(steering.steer).toHaveBeenCalledWith(
            expect.objectContaining({ message: '@scout use these', attachedFiles }),
        );
    });

    it('lists the last messages of a long thread when asked for them', async () => {
        const service = makeService();
        await send(service, 'One');
        await send(service, 'Two');
        await send(service, 'Three');

        const last = await service.list('clara', 'task-1', { limit: 2, newest: true });

        expect(last.map((message) => message.body)).toEqual(['Two', 'Three']);
    });
});
