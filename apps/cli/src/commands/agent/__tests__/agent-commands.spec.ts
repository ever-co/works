import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/http-client', () => ({ getHttpClient: () => http }));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token', organization: 'acme' })),
}));

import { refusal, useCommandRunner } from '../../../test-support/command-runner';
import { listCommand } from '../list';
import { pauseCommand } from '../pause';
import { runCommand } from '../run';
import { steerCommand } from '../steer';
import { stopCommand } from '../stop';

const BUILDER = '22222222-2222-4222-8222-222222222222';
const PAUSED = '55555555-5555-4555-8555-555555555555';
const TWINS = ['66666666-6666-4666-8666-666666666666', '77777777-7777-4777-8777-777777777777'];
const RUN_ID = '33333333-3333-4333-8333-333333333333';

const WORK_ID = '44444444-4444-4444-8444-444444444444';
const PAGE_SIZE = 25;

const AGENTS = [
    { id: BUILDER, name: 'Builder', slug: 'builder', status: 'active' },
    { id: PAUSED, name: 'Night Watch', slug: 'night-watch', status: 'paused' },
    { id: TWINS[0], name: 'Twin', slug: 'twin', status: 'error' },
    { id: TWINS[1], name: 'Twin', slug: 'twin-2', status: 'active' },
];

const STATES = [
    { agentId: PAUSED, reason: 'pausedByYou', note: 'wrong branch' },
    { agentId: TWINS[0], reason: 'stoppedByFailures', failureCount: 3 },
];

describe('works agent', () => {
    const run = useCommandRunner();
    let runningRuns: object[];

    beforeEach(() => {
        runningRuns = [{ id: RUN_ID, agentId: BUILDER, status: 'running' }];
        http.post.mockReset();
        http.get.mockReset();
        http.get.mockImplementation(async (url: string) => {
            if (url.startsWith('/agents/status')) {
                return { data: { statuses: STATES } };
            }
            if (url.startsWith('/agents/runs')) {
                const runs = url.includes('status=running') ? runningRuns : [];
                const offset = Number(new URL(url, 'http://api').searchParams.get('offset'));
                const data = runs.slice(offset, offset + PAGE_SIZE);
                return { data: { data, meta: { total: runs.length } } };
            }
            if (url.startsWith('/agents?')) {
                return { data: { data: AGENTS, meta: { total: 4, limit: 50, offset: 0 } } };
            }
            throw new Error(`unexpected GET ${url}`);
        });
    });

    it('says in the list why an Agent does not work', async () => {
        const { text } = await run(listCommand);

        expect(text).toContain('paused: wrong branch');
        expect(text).toContain('stopped after failures (3)');
    });

    it('lists the Agents assigned to a Work next to the ones made for it', async () => {
        const answers = http.get.getMockImplementation();
        http.get.mockImplementation(async (url: string) => {
            if (url.includes('assignedWorkId=')) {
                return { data: { data: [AGENTS[0], AGENTS[1]], meta: { total: 2 } } };
            }
            if (url.includes('workId=')) {
                return { data: { data: [AGENTS[0]], meta: { total: 1 } } };
            }
            return answers?.(url);
        });

        const { json } = await run(listCommand, '--work', WORK_ID, '--json');

        expect(json.data).toMatchObject({ agents: [{ id: BUILDER }, { id: PAUSED }], total: 2 });
    });

    it('names the ids when two Agents have the same name', async () => {
        const { code, json } = await run(stopCommand, 'twin', '--json');

        expect(code).toBe(2);
        expect(json).toMatchObject({ ok: false, error: { details: { ids: TWINS } } });
        expect(http.post).not.toHaveBeenCalled();
    });

    it('offers to resume a paused Agent and starts nothing', async () => {
        const message = 'This agent is paused. Resume it first.';
        http.post.mockRejectedValue(refusal(409, { message }));

        const { code, text } = await run(runCommand, 'Night Watch');

        expect(code).toBe(1);
        expect(text).toContain(message);
        expect(text).toContain('works agent resume "Night Watch"');
        expect(http.post).toHaveBeenCalledTimes(1);
    });

    it('says that the note for an Agent that was already paused is lost', async () => {
        http.post.mockResolvedValue({ data: { ...AGENTS[1], alreadyPaused: true } });

        const { text } = await run(pauseCommand, PAUSED, '--note', 'new branch');

        expect(text).toContain('was already paused');
        expect(text).toContain('Your note is not saved');
    });

    it('stops the only run that goes on', async () => {
        http.post.mockResolvedValue({ data: { cancelled: true, previousStatus: 'running' } });

        const { code } = await run(stopCommand, 'Builder');

        expect(code).toBe(0);
        expect(http.post.mock.calls[0][0]).toBe(`/agents/${BUILDER}/runs/${RUN_ID}/cancel`);
    });

    it('asks which run when several go on', async () => {
        runningRuns.push({ id: TWINS[0], agentId: BUILDER, status: 'running' });

        const { code, text } = await run(stopCommand, 'Builder');

        expect(code).toBe(2);
        expect(text).toContain(RUN_ID);
        expect(http.post).not.toHaveBeenCalled();
    });

    it('counts every run that goes on, not only the first page of them', async () => {
        runningRuns = Array.from({ length: 30 }, (_, index) => ({ id: `run-${index}` }));

        const { json } = await run(stopCommand, 'Builder', '--json');

        expect(json.error.hint).toContain('has 30 runs that go on');
        expect(json.error.details.ids).toHaveLength(30);
    });

    it('says that a message for an ended run was read by nobody', async () => {
        http.post.mockResolvedValue({ data: { dispatched: 'new-run', runId: RUN_ID } });

        const { code, text } = await run(steerCommand, 'Builder', 'Use the staging key');

        expect(code).toBe(1);
        expect(text).toContain('nobody read the message');
    });
});
