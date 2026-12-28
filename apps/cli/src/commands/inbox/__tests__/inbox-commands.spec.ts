import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/http-client', () => ({ getHttpClient: () => http }));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token', organization: 'acme' })),
}));
const canAsk = vi.hoisted(() => vi.fn(() => false));
vi.mock('../../../utils/terminal', () => ({ canAsk }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock('inquirer', () => ({ default: { prompt } }));

import { refusal, useCommandRunner } from '../../../test-support/command-runner';
import { listCommand } from '../list';
import { replyCommand } from '../reply';

const ID = '88888888-8888-4888-8888-888888888888';

const QUESTION = {
    id: ID,
    kind: 'question',
    title: 'Which database?',
    body: 'There are two.',
    options: [
        { id: 'staging', label: 'The staging one' },
        { id: 'local', label: 'The local one' },
    ],
    status: 'open',
    unread: true,
    answeredAt: null,
    answerText: null,
    answerOptionId: null,
    createdAt: '2026-12-28T09:00:00.000Z',
};

const APPROVAL = {
    ...QUESTION,
    kind: 'approval',
    title: 'Merge the change?',
    options: [
        { id: 'approve', label: 'Approve' },
        { id: 'reject', label: 'Reject' },
    ],
};

describe('works inbox', () => {
    const run = useCommandRunner();
    let message: object;

    beforeEach(() => {
        message = QUESTION;
        canAsk.mockReturnValue(false);
        prompt.mockReset();
        http.post.mockReset();
        http.get.mockReset();
        http.get.mockImplementation(async (url: string) => {
            if (url === `/inbox/${ID}`) {
                return { data: message };
            }
            throw new Error(`unexpected GET ${url}`);
        });
    });

    it('finds an unread message that is not on the first page', async () => {
        const read = { ...QUESTION, unread: false };
        http.get.mockImplementation(async (url: string) => {
            const data = url.includes('offset=100') ? [QUESTION] : Array(100).fill(read);
            return { data: { data, meta: { total: 101, limit: 100, offset: 0, unreadCount: 1 } } };
        });

        const { json } = await run(listCommand, '--unread', '--json');

        expect(json.data.messages).toEqual([QUESTION]);
        expect(json.data).toMatchObject({ unreadCount: 1, hasMore: false });
    });

    it('sends the chosen answer and says how to follow the Agent', async () => {
        const outcome = { item: { ...QUESTION, agentId: 'a1' }, routed: 'resumed' };
        http.post.mockResolvedValue({ data: { ...outcome, runId: 'r1', restart: 'resumed' } });

        const { code, text } = await run(replyCommand, ID, '--choose', 'the staging one');

        expect(code).toBe(0);
        expect(http.post).toHaveBeenCalledWith(`/inbox/${ID}/reply`, {
            text: undefined,
            optionId: 'staging',
        });
        expect(text).toContain('works agent follow a1 r1');
    });

    it('does not promise that an Agent works on when no run took the answer', async () => {
        http.post.mockResolvedValue({ data: { item: QUESTION, routed: 'none', restart: 'none' } });

        const { code, text } = await run(replyCommand, ID, 'The staging one');

        expect(code).toBe(0);
        expect(text).toContain('No run was waiting for it.');
        expect(text).not.toContain('is sent');
    });

    it('does not drop the text a session would not get next to a choice', async () => {
        message = { ...QUESTION, sourceType: 'fleet-session' };

        const { code, text } = await run(replyCommand, ID, 'Only today', '--choose', 'staging');

        expect(code).toBe(2);
        expect(text).toContain('write a text or use --choose, not both');
        expect(http.post).not.toHaveBeenCalled();
    });

    it('says when a message was answered and what the answer was', async () => {
        const answered = {
            ...QUESTION,
            status: 'answered',
            answeredAt: '2026-12-28T10:00:00.000Z',
            answerOptionId: 'local',
        };
        http.post.mockImplementation(async () => {
            message = answered;
            throw refusal(409, { message: 'already answered' });
        });

        const { code, text } = await run(replyCommand, ID, 'staging please');

        expect(code).toBe(1);
        expect(text).toContain('already answered on');
        expect(text).toContain('The local one');
    });

    it('does not let a script answer an approval', async () => {
        message = APPROVAL;

        const { code, text } = await run(replyCommand, ID, '--choose', 'approve');

        expect(code).toBe(2);
        expect(text).toContain(`/org/acme/inbox?id=${ID}`);
        expect(http.post).not.toHaveBeenCalled();
    });

    it('sends an approval only after a person agrees', async () => {
        message = APPROVAL;
        canAsk.mockReturnValue(true);
        prompt.mockResolvedValue({ proceed: false });

        const { text } = await run(replyCommand, ID, 'Only on Monday', '--choose', 'approve');

        const [[question]] = prompt.mock.calls;
        expect(JSON.stringify(question)).toContain('Approve: Only on Monday');
        expect(text).toContain('Nothing was sent.');
        expect(http.post).not.toHaveBeenCalled();
    });
});
