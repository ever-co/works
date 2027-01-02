import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../website-generator/__tests__/website-update.git-backend.fixture';
import { DataGeneratorService } from './data-generator.service';

/**
 * Pictures saved on the items of a Work. The real `GitFacadeService` and `GitOperations` run
 * against a bare repository served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

const FILES = {
    'data/dune/dune.yml': 'name: Dune\nsource_url: https://dune.example\n',
    'data/reef/reef.yml':
        'name: Reef\nsource_url: https://reef.example\nimages:\n  - https://cdn.example/by-hand.png\n',
};

(hasGit ? describe : describe.skip)('DataGeneratorService, pictures saved on items', () => {
    const work = {
        id: 'work-1',
        slug: 'field-notes',
        name: 'Field Notes',
        kind: 'directory',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        getDataRepo: () => DATA.repo,
        getRepoOwner: () => DATA.owner,
        resolveCommitter: () => AUTHOR,
    };
    const user = { id: 'user-1' };

    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let service: DataGeneratorService;

    function published(file: string): string {
        return runGit(['show', `main:${file}`], remotes.dir(DATA));
    }

    function commitCount(): number {
        return Number(runGit(['rev-list', '--count', 'main'], remotes.dir(DATA)));
    }

    function save(
        pictures: { slug: string; sourceUrl: string; image: string }[],
        target: 'without-picture' | 'every-item',
    ): Promise<string[]> {
        return service.saveItemPictures(work as never, user as never, pictures, target);
    }

    beforeEach(async () => {
        root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-item-pictures-'));
        remotes = new BareRemotes(root);
        await remotes.create(DATA);
        remotes.commitFiles(DATA, 'main', FILES);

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
        });
        service = new DataGeneratorService(
            facade,
            {} as never,
            { updateWork: jest.fn(), updateLastPullRequest: jest.fn() } as never,
            { writeToDataRepository: jest.fn() } as never,
            {} as never,
        );
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
        await fs.promises.rm(root, { recursive: true, force: true });
    });

    it('writes the pictures onto their items in one commit and leaves a picture that is there', async () => {
        const before = commitCount();

        const saved = await save(
            [
                {
                    slug: 'dune',
                    sourceUrl: 'https://dune.example',
                    image: 'https://cdn.example/dune.png',
                },
                {
                    slug: 'reef',
                    sourceUrl: 'https://reef.example',
                    image: 'https://cdn.example/reef.png',
                },
            ],
            'without-picture',
        );

        expect(saved).toEqual(['dune']);
        expect(commitCount()).toBe(before + 1);
        expect(published('data/dune/dune.yml')).toContain('https://cdn.example/dune.png');
        expect(published('data/reef/reef.yml')).toBe(FILES['data/reef/reef.yml'].trim());
    });

    it('puts the new picture in front of the ones an item has when every item gets one', async () => {
        const saved = await save(
            [
                {
                    slug: 'reef',
                    sourceUrl: 'https://reef.example',
                    image: 'https://cdn.example/reef.png',
                },
            ],
            'every-item',
        );

        expect(saved).toEqual(['reef']);
        const item = published('data/reef/reef.yml');
        expect(item.indexOf('reef.png')).toBeGreaterThan(-1);
        expect(item.indexOf('by-hand.png')).toBeGreaterThan(item.indexOf('reef.png'));
    });

    it('commits nothing for items that were removed or point to another page now', async () => {
        const before = commitCount();

        const saved = await save(
            [
                {
                    slug: 'dune',
                    sourceUrl: 'https://old.example',
                    image: 'https://cdn.example/old.png',
                },
                {
                    slug: 'gone',
                    sourceUrl: 'https://gone.example',
                    image: 'https://cdn.example/gone.png',
                },
            ],
            'without-picture',
        );

        expect(saved).toEqual([]);
        expect(commitCount()).toBe(before);
    });
});
