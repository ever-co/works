import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import type { WorkSiteContent } from '@ever-works/contracts/api';
import { GitFacadeService } from '../../facades/git.facade';
import { WorkSiteContentService } from '../../services/work-site-content.service';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../website-generator/__tests__/website-update.git-backend.fixture';
import { DataGeneratorService } from './data-generator.service';

/**
 * A person reads and saves the home page copy of a landing page. The real git layer runs against a
 * bare repository served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'harbor-coffee-data' };
const AUTHOR = { name: 'Ben', email: 'ben@example.com' };
const SITE_FILE = [
    'version: 1',
    'kind: landing-page',
    'name: Harbor Coffee',
    'tagline: Roasted by the sea',
    'description: Small batches',
    'author: Ben',
    'nav: []',
    'hero:',
    '  title: Fresh coffee',
    '  highlight: every week',
    '  subtitle: Delivered to your door',
    '  primary: { label: Get started, href: /contact }',
    '',
].join('\n');

(hasGit ? describe : describe.skip)('the home page copy, read and saved by a person', () => {
    const work = {
        id: 'work-1',
        slug: 'harbor-coffee',
        name: 'Harbor Coffee',
        kind: 'landing-page',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        organization: null,
        getDataRepo: () => DATA.repo,
        getRepoOwner: () => DATA.owner,
        resolveCommitter: () => AUTHOR,
    };
    const createPullRequest = jest.fn(async (_options: { head: string; base: string }) => ({
        number: 7,
        url: 'https://git.example.com/acme/harbor-coffee-data/pull/7',
    }));

    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let service: WorkSiteContentService;

    const published = (ref = 'main') => runGit(['show', `${ref}:site.yml`], remotes.dir(DATA));
    const commits = () => runGit(['rev-list', '--count', 'main'], remotes.dir(DATA)).trim();

    /** Somebody commits to the repository itself. */
    function pushSiteFile(text: string): void {
        remotes.commitFiles(DATA, 'main', { 'site.yml': text }, 'refs/heads/main^0');
    }

    async function read(): Promise<{ content: WorkSiteContent; version: string }> {
        const answer = await service.getSiteContent(work.id, 'ben');
        return { content: answer.content!, version: answer.version! };
    }

    beforeEach(async () => {
        root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-site-content-'));
        remotes = new BareRemotes(root);
        await remotes.create(DATA);
        remotes.commitFiles(DATA, 'main', { 'site.yml': SITE_FILE });
        server = await serveGitHttpBackend(remotes.gitRoot);
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const ops = new GitOperations(
            () => ({ username: 'x-access-token', password: 'token' }),
            (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
            { baseDir: path.join(root, 'api') },
        );
        const facade = new GitFacadeService(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        Object.assign(facade, {
            resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
            getPlugin: async () => ops,
            repositoryExists: async () => true,
            createPullRequest,
        });
        createPullRequest.mockClear();
        const access = {
            ensureCanView: async () => ({ work }),
            ensureCanEdit: async () => ({ work }),
        };
        service = new WorkSiteContentService(
            new DataGeneratorService(facade, {} as never, {} as never, {} as never, {} as never),
            access as never,
            { findById: async (id: string) => ({ id }) } as never,
        );
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
        await fs.promises.rm(root, { recursive: true, force: true });
    });

    it('publishes a new headline and answers the version of the file it wrote', async () => {
        const { content, version } = await read();
        content.hero!.title = 'Better coffee';

        const saved = await service.saveSiteContent(work.id, 'ben', { content, version });

        expect(saved.response).toMatchObject({ changed: true, pullRequest: null });
        expect(saved.changedParts).toEqual(['hero']);
        expect(saved.commit).toBe(runGit(['rev-parse', 'main'], remotes.dir(DATA)).trim());
        expect(published()).toContain('title: Better coffee');
        expect(published()).toContain('nav: []');
        expect((await read()).version).toBe(saved.response.version);
    });

    it('refuses a save on top of a copy somebody else changed meanwhile, and keeps theirs', async () => {
        const { content, version } = await read();
        pushSiteFile(SITE_FILE.replace('Fresh coffee', 'Coffee by Paula'));
        content.hero!.title = 'Better coffee';

        await expect(
            service.saveSiteContent(work.id, 'ben', { content, version }),
        ).rejects.toMatchObject({ status: 409, response: { code: 'SITE_CONTENT_CHANGED' } });
        expect(published()).toContain('title: Coffee by Paula');
    });

    it('commits nothing when the copy comes back unchanged', async () => {
        const before = commits();
        const saved = await service.saveSiteContent(work.id, 'ben', await read());
        expect(saved.response.changed).toBe(false);
        expect(saved.commit).toBeNull();
        expect(commits()).toBe(before);
    });

    it('proposes the change on a branch and leaves the published copy as it is', async () => {
        const { content, version } = await read();
        content.hero!.title = 'Better coffee';

        const saved = await service.saveSiteContent(work.id, 'ben', {
            content,
            version,
            createPullRequest: true,
        });

        const [{ head, base }] = createPullRequest.mock.calls[0];
        expect(base).toBe('main');
        expect(published(head)).toContain('title: Better coffee');
        expect(published()).toContain('title: Fresh coffee');
        expect(saved.response).toMatchObject({ version, pullRequest: { number: 7, branch: head } });
        expect(saved.commit).toBeNull();
        expect(await read()).toMatchObject({
            version,
            content: { hero: { title: 'Fresh coffee' } },
        });
    });

    it('answers no copy before the first run, and says so on a save', async () => {
        pushSiteFile('');
        const answer = await service.getSiteContent(work.id, 'ben');
        expect(answer).toMatchObject({ kind: 'landing-page', content: null, version: null });
        await expect(
            service.saveSiteContent(work.id, 'ben', { content: {} as never, version: 'none' }),
        ).rejects.toMatchObject({ response: { code: 'SITE_CONTENT_NOT_GENERATED' } });
    });
});
