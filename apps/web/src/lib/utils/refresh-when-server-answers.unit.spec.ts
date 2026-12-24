import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { serverAnswersAction } = vi.hoisted(() => ({ serverAnswersAction: vi.fn() }));

vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction }));

import { refreshWhenServerAnswers } from './refresh-when-server-answers';

describe('refreshWhenServerAnswers', () => {
    const refresh = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('reloads when the server answers', async () => {
        serverAnswersAction.mockResolvedValue(true);

        await refreshWhenServerAnswers(refresh);

        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('leaves the page alone when the API behind the server does not answer', async () => {
        serverAnswersAction.mockResolvedValue(false);

        await refreshWhenServerAnswers(refresh);

        expect(refresh).not.toHaveBeenCalled();
    });

    it('leaves the page alone when the server itself is away, and reloads later', async () => {
        serverAnswersAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await refreshWhenServerAnswers(refresh);
        expect(refresh).not.toHaveBeenCalled();

        serverAnswersAction.mockResolvedValue(true);
        await refreshWhenServerAnswers(refresh);

        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('reloads a page that was opened before a new version of the web app', async () => {
        serverAnswersAction.mockRejectedValue(
            new UnrecognizedActionError('Server Action "4f1c" was not found on the server.'),
        );

        await refreshWhenServerAnswers(refresh);

        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('asks once while an answer is still open', async () => {
        let answer: (value: boolean) => void = () => undefined;
        serverAnswersAction.mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)));
        const first = refreshWhenServerAnswers(refresh);

        await refreshWhenServerAnswers(refresh);
        answer(true);
        await first;

        expect(serverAnswersAction).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(1);
    });
});
