import { beforeEach, describe, expect, it, vi } from 'vitest';

const summary = vi.fn();
const createTask = vi.fn();
const getAuth = vi.fn();
const reply = vi.fn();
const getInboxItem = vi.fn();
const revalidatePath = vi.fn();
const redirectMock = vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
});

const { FakeApiResponseError } = vi.hoisted(() => {
    class FakeApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
        ) {
            super(message);
        }
    }
    return { FakeApiResponseError };
});

vi.mock('next/navigation', () => ({
    redirect: (path: string) => redirectMock(path),
    unstable_rethrow: (error: unknown) => {
        if (error instanceof Error && error.message.startsWith('NEXT_REDIRECT')) throw error;
    },
}));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('@/app/actions/dashboard/inbox', () => ({
    replyToInboxItemAction: (...args: unknown[]) => reply(...args),
}));
vi.mock('@/lib/api/inbox', () => ({
    inboxAPI: { get: (...args: unknown[]) => getInboxItem(...args) },
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: () => getAuth() }));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: FakeApiResponseError }));
vi.mock('@/lib/api/home', () => ({
    homeAPI: { summary: (...args: unknown[]) => summary(...args) },
}));
vi.mock('@/app/actions/tasks', () => ({
    createTaskAction: (...args: unknown[]) => createTask(...args),
}));

import {
    answerHomeDecisionAction,
    createHomeTaskAction,
    getHomeSummaryAction,
    refreshHomeBlockAction,
} from './home';

/**
 * Home (AW-19) — the server actions behind the morning read and the composer.
 */
describe('home server actions', () => {
    beforeEach(() => {
        summary.mockReset();
        createTask.mockReset();
        getAuth.mockReset();
        reply.mockReset();
        getInboxItem.mockReset();
        revalidatePath.mockReset();
        redirectMock.mockClear();
        getAuth.mockResolvedValue({ id: 'user-1', username: 'dana' });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('redirects an unauthenticated caller before any request is issued', async () => {
        getAuth.mockResolvedValue(null);

        await expect(getHomeSummaryAction()).rejects.toThrow('NEXT_REDIRECT');
        await expect(refreshHomeBlockAction('today')).rejects.toThrow('NEXT_REDIRECT');
        await expect(createHomeTaskAction('summarise the week')).rejects.toThrow('NEXT_REDIRECT');

        expect(summary).not.toHaveBeenCalled();
        expect(createTask).not.toHaveBeenCalled();
    });

    it('reads the summary with the browser timezone', async () => {
        summary.mockResolvedValue({ timezone: 'Europe/Kyiv' });

        await expect(getHomeSummaryAction('Europe/Kyiv')).resolves.toEqual({
            timezone: 'Europe/Kyiv',
        });
        expect(summary).toHaveBeenCalledWith({ tz: 'Europe/Kyiv' });
    });

    it('keeps the wanted blocks when it retries without a refused timezone', async () => {
        summary
            .mockRejectedValueOnce(new FakeApiResponseError('tz', 400))
            .mockResolvedValueOnce({ timezone: 'UTC' });

        await getHomeSummaryAction('Mars/Base', null, ['glance', 'today']);

        expect(summary).toHaveBeenNthCalledWith(1, {
            tz: 'Mars/Base',
            blocks: ['glance', 'today'],
        });
        expect(summary).toHaveBeenNthCalledWith(2, { blocks: ['glance', 'today'] });
    });

    it('retries once without a timezone the API refused', async () => {
        summary
            .mockRejectedValueOnce(new FakeApiResponseError('tz', 400))
            .mockResolvedValueOnce({ timezone: 'UTC', timezoneFallback: true });

        await expect(getHomeSummaryAction('Mars/Base')).resolves.toMatchObject({ timezone: 'UTC' });
        expect(summary).toHaveBeenNthCalledWith(2);
    });

    it("sends the browser's zone as the hint the profile wins over", async () => {
        summary.mockResolvedValue({ timezone: 'America/Los_Angeles' });

        await getHomeSummaryAction(null, 'America/Los_Angeles');

        expect(summary).toHaveBeenCalledTimes(1);
        expect(summary).toHaveBeenCalledWith({ browserTz: 'America/Los_Angeles' });
    });

    it('retries without browserTz when an API older than the parameter refuses it (400)', async () => {
        // An API without `browserTz` answers 400: `forbidNonWhitelisted`.
        summary
            .mockRejectedValueOnce(
                new FakeApiResponseError('property browserTz should not exist', 400),
            )
            .mockResolvedValueOnce({ timezone: 'UTC', timezoneFallback: true });

        await expect(getHomeSummaryAction(null, 'America/Los_Angeles')).resolves.toMatchObject({
            timezone: 'UTC',
        });
        expect(summary).toHaveBeenNthCalledWith(1, { browserTz: 'America/Los_Angeles' });
        expect(summary).toHaveBeenNthCalledWith(2);
    });

    it('with both, drops the refused tz first, then browserTz, then answers bare', async () => {
        summary
            .mockRejectedValueOnce(new FakeApiResponseError('tz', 400))
            .mockRejectedValueOnce(new FakeApiResponseError('browserTz', 400))
            .mockRejectedValueOnce(new FakeApiResponseError('tz', 400))
            .mockResolvedValueOnce({ timezone: 'UTC', timezoneFallback: true });

        await expect(getHomeSummaryAction('Mars/Base', 'Europe/Kyiv')).resolves.toMatchObject({
            timezone: 'UTC',
        });
        expect(summary.mock.calls).toEqual([
            [{ tz: 'Mars/Base', browserTz: 'Europe/Kyiv' }],
            [{ browserTz: 'Europe/Kyiv' }],
            [{ tz: 'Mars/Base' }],
            [],
        ]);
    });

    it('gives up after the last attempt and rejects with its error', async () => {
        summary.mockRejectedValue(new FakeApiResponseError('still refused', 400));

        await expect(getHomeSummaryAction(null, 'Europe/Kyiv')).rejects.toThrow('still refused');
        expect(summary).toHaveBeenCalledTimes(2);
    });

    it('lets any other failure reject', async () => {
        summary.mockRejectedValue(new FakeApiResponseError('down', 500));
        await expect(getHomeSummaryAction('UTC')).rejects.toThrow('down');
        expect(summary).toHaveBeenCalledTimes(1);
    });

    it('re-reads a single block', async () => {
        summary.mockResolvedValue({});
        await refreshHomeBlockAction('today', 'UTC');
        expect(summary).toHaveBeenCalledWith({ tz: 'UTC', blocks: ['today'] });
    });

    describe('createHomeTaskAction', () => {
        it('creates an unscoped Task with a derived title and the sentence as description (S2)', async () => {
            createTask.mockResolvedValue({ id: 'task-1', title: 'summarise the week' });

            const result = await createHomeTaskAction('  summarise the week  ');

            expect(result).toEqual({
                ok: true,
                task: { id: 'task-1', title: 'summarise the week' },
            });
            expect(createTask).toHaveBeenCalledWith({
                title: 'summarise the week',
                description: 'summarise the week',
            });
        });

        it('refuses text under 3 or over 2000 characters without a request (S14)', async () => {
            await expect(createHomeTaskAction(' ab ')).resolves.toEqual({
                ok: false,
                reason: 'invalid',
            });
            await expect(createHomeTaskAction('a'.repeat(2001))).resolves.toEqual({
                ok: false,
                reason: 'invalid',
            });
            expect(createTask).not.toHaveBeenCalled();
        });

        it('tells a throttle apart from any other failure (S13)', async () => {
            createTask.mockRejectedValueOnce(new FakeApiResponseError('slow down', 429));
            await expect(createHomeTaskAction('summarise the week')).resolves.toEqual({
                ok: false,
                reason: 'throttled',
            });

            createTask.mockRejectedValueOnce(new Error('offline'));
            await expect(createHomeTaskAction('summarise the week')).resolves.toEqual({
                ok: false,
                reason: 'failed',
            });
        });
    });

    describe('answerHomeDecisionAction', () => {
        it('sends the chosen option and hands back what became of it', async () => {
            reply.mockResolvedValue({ item: { id: 'i1' }, routed: 'resumed', restart: 'queued' });

            await expect(answerHomeDecisionAction('i1', 'yes')).resolves.toEqual({
                ok: true,
                routed: 'resumed',
                restart: 'queued',
            });
            expect(reply).toHaveBeenCalledWith('i1', { optionId: 'yes' });
        });

        it('says "already decided" when somebody answered it in the meantime', async () => {
            reply.mockRejectedValue(new FakeApiResponseError('already answered', 409));
            getInboxItem.mockResolvedValue({ id: 'i1', status: 'answered' });

            await expect(answerHomeDecisionAction('i1', 'yes')).resolves.toEqual({
                ok: true,
                routed: 'already-decided',
            });
            expect(revalidatePath).toHaveBeenCalled();
        });

        it('keeps a conflict on a decision that is still open a failure', async () => {
            reply.mockRejectedValue(new FakeApiResponseError('run is busy', 409));
            getInboxItem.mockResolvedValue({ id: 'i1', status: 'open' });

            await expect(answerHomeDecisionAction('i1', 'yes')).resolves.toEqual({ ok: false });
        });

        it('sends a person without a session to sign in', async () => {
            reply.mockRejectedValue(new Error('NEXT_REDIRECT:/login'));

            await expect(answerHomeDecisionAction('i1', 'yes')).rejects.toThrow('NEXT_REDIRECT');
        });
    });
});
