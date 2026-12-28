import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/http-client', () => ({ getHttpClient: () => http }));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token', organization: 'acme' })),
}));

import { refusal, useCommandRunner } from '../../../test-support/command-runner';
import { completeCommand } from '../complete';
import { createCommand } from '../create';
import { listCommand } from '../list';
import { runCommand } from '../run';
import { showCommand } from '../show';

const ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MISSION = { id: ID, title: 'Quiet cafes', description: 'In Lyon', status: 'active' };

describe('works mission', () => {
    const run = useCommandRunner();

    beforeEach(() => {
        http.post.mockReset();
        http.get.mockReset();
        http.get.mockResolvedValue({ data: MISSION });
        http.post.mockResolvedValue({ data: MISSION });
    });

    it('makes a Mission with a schedule a scheduled one', async () => {
        const { text } = await run(
            createCommand,
            '--description',
            'Find quiet cafes',
            '--schedule',
            '0 9 * * 1',
        );

        const body = http.post.mock.calls[0][1];
        expect(body).toMatchObject({ type: 'scheduled', schedule: '0 9 * * 1' });
        expect(text).toContain(`/org/acme/missions/${ID}`);
    });

    it('does not show your own Missions for a view that does not exist', async () => {
        const { code, json } = await run(listCommand, '--view', 'team', '--json');

        expect(code).toBe(2);
        expect(json.error.hint).toContain('use one of mine, shared, organization');
        expect(http.get).not.toHaveBeenCalled();
    });

    it('tells Works it may not read from a Mission without any', async () => {
        http.get.mockImplementation(async (url: string) => {
            if (url === `/me/missions/${ID}`) return { data: MISSION };
            throw refusal(404, { message: 'Mission not found' });
        });

        const { json } = await run(showCommand, ID, '--json');
        const { text } = await run(showCommand, ID);

        expect(json.data.works).toBeNull();
        expect(text).toContain('did not show you: budget, Works');
    });

    it('fails when a run brought nothing, with the reason of the platform', async () => {
        const answer = { status: 'cap-hit', missionId: ID, message: 'outstanding=5 >= cap=5' };
        http.post.mockResolvedValue({ data: answer });

        const { code, json } = await run(runCommand, ID, '--json');

        expect(code).toBe(1);
        expect(json.error.hint).toContain('outstanding=5');
        expect(json.error.details.status).toBe('cap-hit');
    });

    it('completes nothing in a script without --yes', async () => {
        const { code } = await run(completeCommand, ID, '--json');

        expect(code).toBe(2);
        expect(http.post).not.toHaveBeenCalled();
    });
});
