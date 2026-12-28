import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command } from 'commander';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/http-client', () => ({ getHttpClient: () => http }));
vi.mock('../../../utils/wait', () => ({ wait: vi.fn(async () => undefined) }));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token', organization: 'acme' })),
}));

import { diffCommand } from '../diff';
import { listCommand } from '../list';
import { moveCommand } from '../move';
import { openCommand } from '../open';
import { runCommand } from '../run';
import { showCommand } from '../show';

const TASK_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

function refusal(status: number, data: object) {
    return Object.assign(new Error('refused'), { response: { status, data } });
}

function runDetail(run: object, entries: object[] = []) {
    const base = { id: RUN_ID, agentId: AGENT_ID, awaitingInput: false, queuedReason: null };
    return { data: { run: { ...base, ...run }, timeline: { entries, nextCursor: null } } };
}

describe('works task', () => {
    let output: string;
    let printed: string[];

    async function run(command: Command, ...args: string[]) {
        output = '';
        printed = [];
        let code = 0;
        try {
            await command.parseAsync(args, { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            code = error.code;
        }
        return { code, json: output ? JSON.parse(output) : null, text: printed.join('\n') };
    }

    beforeEach(() => {
        http.get.mockReset();
        http.post.mockReset();
        http.get.mockImplementation(async (url: string) => {
            if (url.startsWith('/tasks?')) {
                const rows = [
                    { id: 'another-task', slug: 'T-120', title: 'Later' },
                    { id: TASK_ID, slug: 'T-12', title: 'Fix the login' },
                ];
                return { data: { data: rows, meta: { total: 2, limit: 200, offset: 0 } } };
            }
            throw new Error(`unexpected GET ${url}`);
        });
        vi.spyOn(console, 'log').mockImplementation((...parts) => {
            printed.push(parts.join(' '));
        });
        vi.spyOn(console, 'error').mockImplementation((...parts) => {
            printed.push(parts.join(' '));
        });
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            output += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Exit(Number(code));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('finds a Task by its whole number and prints its address in the organization', async () => {
        const { text } = await run(openCommand, 't-12');

        expect(text).toBe(`http://localhost:3000/org/acme/tasks/${TASK_ID}`);
    });

    it('names a status that does not exist before it asks the platform', async () => {
        const { code, json } = await run(listCommand, '--status', 'todo,later', '--json');

        expect(code).toBe(2);
        expect(json.error.hint).toContain('"later" is not one of backlog');
        expect(http.get).not.toHaveBeenCalled();
    });

    it('does not take a word for the length of a list', async () => {
        const { code, json } = await run(listCommand, '--limit', 'all', '--json');

        expect(code).toBe(2);
        expect(json.error.hint).toContain('--limit must be a whole number');
        expect(http.get).not.toHaveBeenCalled();
    });

    it('prints a refused move in the words of the platform and offers no way around it', async () => {
        const message = 'This Task still needs 1 approval.';
        http.post.mockRejectedValue(refusal(403, { message, code: 'APPROVALS_MISSING' }));

        const { code, json, text } = await run(moveCommand, 'T-12', 'Done', '--json');

        expect(http.post.mock.calls[0]).toEqual([`/tasks/${TASK_ID}/transition`, { to: 'done' }]);
        expect(code).toBe(1);
        expect(json.error).toMatchObject({ hint: message, details: { code: 'APPROVALS_MISSING' } });
        expect(text).not.toContain('force');
    });

    it('tells sub-tasks it may not read from a Task without any', async () => {
        const task = { id: TASK_ID, slug: 'T-12', title: 'Login', status: 'todo', priority: 'p1' };
        http.get.mockImplementation(async (url: string) => {
            if (url === `/tasks/${TASK_ID}`) return { data: task };
            if (url.startsWith('/agents/runs')) return { data: { data: [] } };
            throw refusal(404, { message: 'Task not found' });
        });

        const { json } = await run(showCommand, TASK_ID, '--json');
        const { text } = await run(showCommand, TASK_ID);

        expect(json.data.subtasks).toBeNull();
        expect(text).toContain('did not show you: sub-tasks, cost');
    });

    it('keeps a file without lines out of the patch and names it', async () => {
        const files = [
            { path: 'logo.png', status: 'modified', additions: 0, deletions: 0 },
            { path: 'a.txt', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@' },
            { path: 'new.txt', previousPath: 'old.txt', status: 'renamed' },
        ];
        http.get.mockResolvedValue({ data: { diff: { files, totalFiles: 3 }, prUrl: null } });

        await run(diffCommand, TASK_ID);

        const patch = vi.mocked(console.log).mock.calls.join('\n');
        const notes = vi.mocked(console.error).mock.calls.join('\n');
        expect(patch).not.toContain('logo.png');
        expect(patch).toContain('+++ b/a.txt');
        expect(patch).toContain('rename to new.txt');
        expect(notes).toContain('logo.png');
    });

    it('follows a run until it ends and prints every line once', async () => {
        const started = { runId: RUN_ID, dispatched: true, parked: false };
        const line = { id: '1', kind: 'assistant-message', cursor: 'c1', text: 'Reading the code' };
        http.post.mockResolvedValue({ data: started });
        http.get
            .mockResolvedValueOnce(runDetail({ status: 'running' }, [line]))
            .mockRejectedValueOnce(refusal(503, { message: 'restarting' }))
            .mockResolvedValueOnce(runDetail({ status: 'completed', summary: 'Fixed.' }));

        const { code, text } = await run(runCommand, TASK_ID, '--wait');

        expect(code).toBe(0);
        expect(text.split('Reading the code')).toHaveLength(2);
        expect(text).toContain('Fixed.');
        expect(http.get.mock.calls[2][0]).toContain('cursor=c1');
    });

    it('says in words why a run waits', async () => {
        const started = { runId: RUN_ID, dispatched: false, parked: true };
        http.post.mockResolvedValue({ data: { ...started, queuedReason: 'work-paused' } });

        const { code, text } = await run(runCommand, TASK_ID);

        expect(code).toBe(0);
        expect(text).toContain('waits: the Work is paused');
    });

    it('ends with exit code 1 when the Agent stopped with a question', async () => {
        http.post.mockResolvedValue({ data: { runId: RUN_ID, dispatched: true, parked: false } });
        http.get.mockResolvedValue(runDetail({ status: 'completed', awaitingInput: true }));

        const { code, json } = await run(runCommand, TASK_ID, '--wait', '--json');

        expect(code).toBe(1);
        expect(json.error.details.advice).toContain('/org/acme/inbox');
    });
});
