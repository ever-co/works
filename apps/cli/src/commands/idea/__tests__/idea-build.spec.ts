import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/http-client', () => ({ getHttpClient: () => http }));
vi.mock('../../../utils/wait', () => ({ wait: vi.fn(async () => undefined) }));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token', organization: 'acme' })),
}));
const spinner = vi.hoisted(() => ({ text: '', start: vi.fn(), stop: vi.fn() }));
vi.mock('ora', () => ({ default: () => ({ ...spinner, start: () => spinner }) }));

import { refusal, useCommandRunner } from '../../../test-support/command-runner';
import { buildCommand } from '../build';
import { listCommand } from '../list';

const ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const WORK_ID = '44444444-4444-4444-8444-444444444444';

const IDEA = { id: ID, title: 'Quiet cafes', description: 'In Lyon', status: 'pending' };

const OFFER = {
    kinds: ['website', 'directory'],
    suggestedKind: 'directory',
    buildKind: null,
    buildPluginIds: null,
    targetWorkId: null,
    plugins: [
        { pluginId: 'search', name: 'Search', alwaysOn: false, setup: null },
        { pluginId: 'pictures', name: 'Pictures', alwaysOn: false, setup: 'key' },
    ],
    works: [{ id: WORK_ID, name: 'Site', slug: 'site' }],
    automaticBuilds: true,
};

describe('works idea', () => {
    const run = useCommandRunner();
    let offer: object;
    let states: object[];

    beforeEach(() => {
        offer = OFFER;
        states = [IDEA];
        http.post.mockReset();
        http.get.mockReset();
        http.get.mockImplementation(async (url: string) => {
            if (url.endsWith('/build-options')) {
                return { data: offer };
            }
            if (url === `/me/work-proposals/${ID}`) {
                const [state] = states;
                if (states.length > 1) states.shift();
                return { data: state };
            }
            if (url.startsWith('/me/work-proposals?')) {
                return { data: [IDEA, IDEA] };
            }
            throw new Error(`unexpected GET ${url}`);
        });
        http.post.mockResolvedValue({ data: { proposal: { ...IDEA, status: 'queued' } } });
    });

    it('asks the platform for every status by its own name', async () => {
        const { json } = await run(
            listCommand,
            '--status',
            'pending,failed',
            '--limit',
            '1',
            '--json',
        );

        expect(http.get.mock.calls[0][0]).toContain('statuses=pending&statuses=failed');
        expect(json.data).toEqual({ ideas: [IDEA], hasMore: true });
    });

    it('says what it builds and with which plugins that are ready', async () => {
        const { code, text } = await run(buildCommand, ID, '--yes');

        expect(code).toBe(0);
        expect(text).toContain('Creates a new Work: directory');
        expect(text).toContain('Without: Pictures (needs a key)');
        expect(http.post).toHaveBeenCalledWith(`/me/work-proposals/${ID}/build`, {
            kind: 'directory',
            pluginIds: ['search'],
            targetWorkId: null,
        });
    });

    it('names a ready plugin that the last build went without', async () => {
        const plugins = OFFER.plugins.map((plugin) => ({ ...plugin, setup: null }));
        offer = { ...OFFER, plugins, buildPluginIds: ['search'] };

        const { text } = await run(buildCommand, ID, '--yes');

        expect(text).toContain('Without, like the last build: Pictures');
        expect(http.post.mock.calls[0][1]).toMatchObject({ pluginIds: ['search'] });
    });

    it('improves the Work the Idea was written for', async () => {
        offer = { ...OFFER, targetWorkId: WORK_ID, automaticBuilds: false };

        const { text } = await run(buildCommand, ID, '--yes');

        expect(text).toContain('Improves the Work: Site');
        expect(http.post.mock.calls[0][0]).toBe(`/me/work-proposals/${ID}/improve`);
    });

    it('makes no new Work when the Work the Idea was written for is gone', async () => {
        offer = { ...OFFER, targetWorkId: ID };
        const answers = http.get.getMockImplementation();
        http.get.mockImplementation(async (url: string) => {
            if (url === `/works/${ID}`) throw refusal(404, { message: 'Work not found' });
            return answers?.(url);
        });

        const { code, text } = await run(buildCommand, ID, '--yes');

        expect(code).toBe(1);
        expect(text).toContain('Work not found');
        expect(text).toContain('Choose another one with --into');
        expect(http.post).not.toHaveBeenCalled();
    });

    it('starts nothing where nobody would run the build', async () => {
        offer = { ...OFFER, automaticBuilds: false };

        const { code, text } = await run(buildCommand, ID, '--yes');

        expect(code).toBe(1);
        expect(text).toContain(`/org/acme/works/new?proposal=${ID}&kind=directory`);
        expect(http.post).not.toHaveBeenCalled();
    });

    it('waits until the Idea became a Work', async () => {
        const building = { ...IDEA, status: 'building' };
        states = [
            IDEA,
            building,
            building,
            { ...IDEA, status: 'accepted', acceptedWorkId: WORK_ID },
        ];

        const { code, json } = await run(buildCommand, ID, '--yes', '--wait', '--json');

        expect(code).toBe(0);
        expect(json.data).toMatchObject({ workId: WORK_ID, isFinished: true });
    });

    it('gives the reason of a failed build and the page of the Idea', async () => {
        states = [IDEA, { ...IDEA, status: 'failed', failureMessage: 'The provider said no' }];

        const { code, text } = await run(buildCommand, ID, '--yes', '--wait');

        expect(code).toBe(1);
        expect(text).toContain('The provider said no');
        expect(text).toContain(`/org/acme/ideas/${ID}`);
    });

    it('leads to Billing when the credits are gone', async () => {
        http.post.mockRejectedValue(refusal(402, { message: 'You have no credits left.' }));

        const { code, text } = await run(buildCommand, ID, '--yes');

        expect(code).toBe(1);
        expect(text).toContain('You have no credits left.');
        expect(text).toContain('/settings/billing');
    });
});
