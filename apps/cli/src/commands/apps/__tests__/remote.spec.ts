import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { build, deploy, inspect, link, status } from '../remote';

const auth = vi.hoisted(() => ({ getCredentials: vi.fn() }));
vi.mock('../../auth', () => auth);
const app = '11111111-1111-4111-8111-111111111111';
const buildId = '22222222-2222-4222-8222-222222222222';
const deploymentId = '33333333-3333-4333-8333-333333333333';
const sha = 'a'.repeat(40);
const repo = 'https://github.com/example/notes';
const source = {
    repository: { url: repo, fullName: 'example/notes', defaultBranch: 'main' },
    modes: { link: { available: true } },
    defaultMode: 'link',
    targetOwners: [],
    blueprint: { status: 'none' },
    license: { class: 'green' },
    deployTargets: {
        none: { available: true },
        'your-cluster': { available: true, providerId: 'k8s' },
    },
};
const built = { id: buildId, commitSha: sha, status: 'succeeded', deployable: true };
const state = {
    state: 'live',
    target: 'your-cluster',
    url: 'https://notes.example.test',
    currentDeployment: { id: deploymentId },
    stale: false,
};
const spec = {
    headCommitSha: sha,
    effectiveCommitSha: sha,
    evaluationPending: false,
    validationStatus: 'valid',
};
const routes: Record<string, object> = {
    'POST /works/app-source/inspect': source,
    'POST /works': { work: { id: app } },
    ['GET /works/' + app + '/app-spec']: spec,
    ['GET /works/' + app + '/app-status']: state,
    ['POST /works/' + app + '/builds']: { build: built },
    ['GET /works/' + app + '/builds/' + buildId]: built,
    ['POST /works/' + app + '/deploy/builds/' + buildId]: {
        status: 'accepted',
        deploymentId,
        dispatched: true,
    },
    ['GET /works/' + app + '/app-deployments']: {
        deployments: [{ id: deploymentId, buildId, current: true, state: 'READY' }],
    },
};
const requests: Array<{ key: string; body: unknown }> = [];
const server = createServer(async (req, res) => {
    const key = req.method + ' ' + req.url?.replace(/^\/api\//, '/');
    let text = '';
    for await (const chunk of req) text += chunk;
    requests.push({ key, body: text ? JSON.parse(text) : undefined });
    const result = routes[key];
    res.writeHead(result ? 200 : 404, { 'Content-Type': 'application/json' }).end(
        JSON.stringify(result ?? {}),
    );
});

beforeAll(async () => {
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', () => ready()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error();
    auth.getCredentials.mockResolvedValue({
        token: 'test-only',
        apiUrl: 'http://127.0.0.1:' + address.port,
    });
});
afterAll(() => {
    server.closeAllConnections();
    server.close();
});

describe('trusted App source through the Works HTTP client', () => {
    it('sends an explicit no-agent link request and pins the same Work, commit, Build and Deployment', async () => {
        expect((await inspect(repo)).data).toMatchObject({ repository: 'example/notes' });
        await link(repo, {
            name: 'notes',
            confirm: 'example/notes',
            mode: 'link',
            target: 'your-cluster',
        });
        expect(requests.at(-1)).toMatchObject({
            key: 'POST /works',
            body: {
                kind: 'app',
                autoProvision: false,
                repositoryMode: 'link',
                repositoryUrl: repo,
                deployProvider: 'k8s',
            },
        });
        expect((await status(app)).data).toMatchObject({ id: app, head: sha, effective: sha });
        const result = await build(app, sha, true);
        expect(result.data).toMatchObject({ buildId, commitSha: sha });
        expect(requests.at(-1)?.body).toEqual({ commitSha: sha });
        const queued = await deploy(app, buildId, false);
        expect(queued.data).toMatchObject({ status: 'accepted' });
        expect(requests.at(-1)).toEqual({
            key: 'POST /works/' + app + '/deploy/builds/' + buildId,
            body: {},
        });
        expect((await deploy(app, buildId, true)).data).toMatchObject({
            status: 'live',
            url: state.url,
        });
    });

    it('stops on an older deployment API without falling back to owner confirmation', async () => {
        const key = 'POST /works/' + app + '/deploy/builds/' + buildId;
        const before = requests.length;
        const original = routes[key];
        delete routes[key];
        try {
            await expect(deploy(app, buildId, false)).rejects.toMatchObject({
                code: 'deploy_route_unavailable',
            });
            expect(requests.slice(before).filter((request) => request.key.startsWith('POST'))).toEqual([
                { key, body: {} },
            ]);
        } finally {
            routes[key] = original;
        }
    });

    it('never sends a create request after a mismatched review', async () => {
        const before = requests.length;
        await expect(
            link(repo, { name: 'notes', confirm: 'example/other', mode: 'link', target: 'none' }),
        ).rejects.toMatchObject({ exitCode: 2 });
        expect(requests.slice(before).map((r) => r.key)).toEqual([
            'POST /works/app-source/inspect',
        ]);
    });

    it('refuses to build or deploy a different effective revision', async () => {
        const before = requests.length;
        spec.headCommitSha = 'b'.repeat(40);
        try {
            await expect(build(app, sha, true)).rejects.toMatchObject({ exitCode: 3 });
            await expect(deploy(app, buildId, false)).rejects.toMatchObject({ exitCode: 3 });
            expect(requests.slice(before).every((r) => r.key.startsWith('GET '))).toBe(true);
        } finally {
            spec.headCommitSha = sha;
        }
    });

    it('a missing login or invalid repo makes no HTTP calls', async () => {
        const before = requests.length;
        auth.getCredentials.mockResolvedValueOnce(null);
        await expect(inspect(repo)).rejects.toMatchObject({ exitCode: 3 });
        await expect(inspect('https://github.com/example/notes?ref=x')).rejects.toMatchObject({
            exitCode: 2,
        });
        expect(requests.length).toBe(before);
    });
});
