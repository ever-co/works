import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ExportedWork } from './types';
import { makeFolderSync } from './__tests__/github-sync-folder.bench';

/**
 * Two Works of one account can have one short name, a personal one and one of an
 * organization. Each gets its own folder in the sync repository, and a restore brings back
 * both.
 */
describe('GitHubSyncService, two Works with one short name', () => {
    let repoDir: string;

    beforeEach(() => {
        repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-work-folders-'));
    });

    afterEach(() => {
        fs.rmSync(repoDir, { recursive: true, force: true });
    });

    function writeRepoFile(content: unknown, ...parts: string[]): void {
        const filePath = path.join(repoDir, ...parts);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(content), 'utf-8');
    }

    function restoredOwners(works: ExportedWork[]): (string | undefined)[] {
        return works.map((work) => work.owner).sort();
    }

    function work(owner: string, content: Record<string, unknown> = {}): ExportedWork {
        return {
            slug: 'garden-tools',
            name: `Garden tools of ${owner}`,
            owner,
            members: [],
            customDomains: [],
            workPlugins: [],
            items: [],
            categories: [],
            tags: [],
            collections: [],
            comparisons: [],
            ...content,
        } as unknown as ExportedWork;
    }

    function readRepoFile(...parts: string[]): any {
        return JSON.parse(fs.readFileSync(path.join(repoDir, ...parts), 'utf-8'));
    }

    function hasFolder(...parts: string[]): boolean {
        return fs.existsSync(path.join(repoDir, ...parts));
    }

    const shadeTag = { id: 'shade', name: 'Shade' };
    const comparison = { slug: 'a-vs-b', title: 'A vs B', markdown: '# A vs B' };
    const personal = work('octocat', { tags: [shadeTag] });
    const club = work('garden-club', { comparisons: [comparison] });

    it('writes each Work into its own folder, and a restore brings back both', async () => {
        const { push, pull } = makeFolderSync(repoDir);

        await push({ works: [personal, club] });

        expect(readRepoFile('works', 'garden-tools', 'config.json').owner).toBe('garden-club');
        expect(readRepoFile('works-by-owner', 'octocat', 'garden-tools', 'tags.json')).toEqual([
            shadeTag,
        ]);
        expect(hasFolder('works', 'garden-tools', 'tags.json')).toBe(false);
        const { works } = (await pull()).data;
        expect(restoredOwners(works)).toEqual(['garden-club', 'octocat']);
        expect(works.find((restored) => restored.owner === 'octocat')?.tags).toEqual([shadeTag]);
        expect(works.find((restored) => restored.owner === 'garden-club')?.comparisons).toEqual([
            comparison,
        ]);
    });

    it('keeps each Work in its folder whatever the order of the export', async () => {
        const { push } = makeFolderSync(repoDir);
        await push({ works: [personal, club] });

        await push({ works: [club, personal] });

        expect(readRepoFile('works', 'garden-tools', 'config.json').owner).toBe('garden-club');
        expect(hasFolder('works-by-owner', 'octocat', 'garden-tools')).toBe(true);
    });

    it('leaves the folder of the name to the Work an earlier sync wrote there', async () => {
        const { push } = makeFolderSync(repoDir);
        await push({ works: [personal] });

        await push({ works: [personal, club] });

        expect(readRepoFile('works', 'garden-tools', 'config.json').owner).toBe('octocat');
        expect(readRepoFile('works', 'garden-tools', 'tags.json')).toEqual([shadeTag]);
        expect(
            readRepoFile('works-by-owner', 'garden-club', 'garden-tools', 'comparisons.json'),
        ).toEqual([comparison]);
    });

    it.each([
        ['moves to another owner', { owner: 'allotments' }],
        ['gets another short name', { slug: 'club-tools' }],
    ])('leaves no folder behind when a Work %s', async (_change, change) => {
        const { push, pull } = makeFolderSync(repoDir);
        await push({ works: [personal] });
        await push({ works: [personal, club] });

        await push({ works: [personal, { ...club, ...change } as ExportedWork] });

        expect(hasFolder('works-by-owner', 'garden-club')).toBe(false);
        expect((await pull()).data.works).toHaveLength(2);
    });

    it('keeps the folder of a Work whose content could not be read', async () => {
        const { push } = makeFolderSync(repoDir);
        await push({ works: [personal] });
        await push({ works: [personal, club] });

        await push({
            works: [personal, work('garden-club')],
            failedReads: [
                {
                    owner: 'Work garden-tools',
                    part: 'its content',
                    place: { section: 'works', slug: 'garden-tools', field: 'content' },
                },
            ],
        });

        expect(
            readRepoFile('works-by-owner', 'garden-club', 'garden-tools', 'comparisons.json'),
        ).toEqual([comparison]);
    });

    it('keeps every folder when the export fails', async () => {
        const { push, pull } = makeFolderSync(repoDir);
        await push({ works: [personal] });
        await push({ works: [personal, club] });

        await expect(push({ exportFails: true })).rejects.toThrow();

        expect(hasFolder('works-by-owner', 'garden-club', 'garden-tools', 'config.json')).toBe(
            true,
        );
        expect((await pull()).data.works).toHaveLength(2);
    });

    it('keeps the folder a moved Work left while a part of the sync could not be read', async () => {
        const { push } = makeFolderSync(repoDir);
        await push({ works: [personal] });
        await push({ works: [personal, club] });

        await push({
            works: [personal, { ...club, owner: 'allotments' } as ExportedWork],
            failedReads: [
                {
                    owner: 'Task T-5',
                    part: 'its chat messages',
                    place: { section: 'tasks', slug: 'T-5', field: 'chat' },
                },
            ],
        });

        expect(hasFolder('works-by-owner', 'garden-club', 'garden-tools', 'config.json')).toBe(
            true,
        );
    });

    it('takes only its own files from a folder it leaves', async () => {
        const { push, pull } = makeFolderSync(repoDir);
        await push({ works: [personal] });
        await push({ works: [personal, club] });
        writeRepoFile('Seed order', 'works-by-owner', 'garden-club', 'garden-tools', 'notes.json');

        await push({ works: [personal, { ...club, owner: 'allotments' } as ExportedWork] });

        expect(readRepoFile('works-by-owner', 'garden-club', 'garden-tools', 'notes.json')).toBe(
            'Seed order',
        );
        expect(hasFolder('works-by-owner', 'garden-club', 'garden-tools', 'config.json')).toBe(
            false,
        );
        expect(restoredOwners((await pull()).data.works)).toEqual(['allotments', 'octocat']);
    });

    it('restores the Work kept in the folder of its owner next to the one in works', async () => {
        writeRepoFile({ version: 2 }, 'manifest.json');
        writeRepoFile(
            { name: 'Garden tools', owner: 'octocat' },
            'works',
            'garden-tools',
            'config.json',
        );
        writeRepoFile(
            { name: 'Club garden tools', owner: 'garden-club' },
            'works-by-owner',
            'garden-club',
            'garden-tools',
            'config.json',
        );
        writeRepoFile(
            [{ id: 'shade', name: 'Shade' }],
            'works-by-owner',
            'garden-club',
            'garden-tools',
            'tags.json',
        );
        const { pull } = makeFolderSync(repoDir);

        const { works } = (await pull()).data;

        expect(works.map((work) => work.slug)).toEqual(['garden-tools', 'garden-tools']);
        expect(restoredOwners(works)).toEqual(['garden-club', 'octocat']);
        const club = works.find((work) => work.owner === 'garden-club');
        expect(club?.name).toBe('Club garden tools');
        expect(club?.tags).toEqual([{ id: 'shade', name: 'Shade' }]);
    });

    describe('when the Work of the folder of the name is gone', () => {
        const anna = work('anna', { items: [{ slug: 'rake', name: 'Rake' }] });
        const zoe = work('zoe', { items: [{ slug: 'hoe', name: 'Hoe' }] });
        const zoeUnread = work('zoe');

        async function pushBoth(): Promise<ReturnType<typeof makeFolderSync>> {
            const sync = makeFolderSync(repoDir);
            await sync.push({ works: [anna, zoe] });
            expect(readRepoFile('works', 'garden-tools', 'config.json').owner).toBe('anna');
            return sync;
        }

        function expectOnlyZoe(works: ExportedWork[]): void {
            expect(restoredOwners(works)).toEqual(['zoe']);
            expect(works[0].items).toEqual([{ slug: 'hoe', name: 'Hoe' }]);
            expect(hasFolder('works-by-owner')).toBe(false);
        }

        it('keeps the files of the Work that takes the folder over when its repository is empty', async () => {
            const { push, pull } = await pushBoth();

            await push({ works: [zoeUnread], emptyRepositories: ['garden-tools'] });

            expect(readRepoFile('works', 'garden-tools', 'config.json').owner).toBe('zoe');
            expectOnlyZoe((await pull()).data.works);
        });

        it('keeps the files of the Work that takes the folder over when they could not be read', async () => {
            const { push, pull } = await pushBoth();

            await push({
                works: [zoeUnread],
                failedReads: [
                    {
                        owner: 'Work garden-tools',
                        part: 'its content',
                        place: { section: 'works', slug: 'garden-tools', field: 'content' },
                    },
                ],
            });

            expectOnlyZoe((await pull()).data.works);
        });

        it('keeps each Work its own files when the Work of the folder moved to another owner', async () => {
            const { push, pull } = await pushBoth();

            await push({
                works: [work('zinnia'), zoeUnread],
                failedReads: [
                    {
                        owner: 'Work garden-tools',
                        part: 'its content',
                        place: { section: 'works', slug: 'garden-tools', field: 'content' },
                    },
                ],
            });

            const { works } = (await pull()).data;
            expect(restoredOwners(works)).toEqual(['zinnia', 'zoe']);
            const itemsOf = (owner: string) =>
                works.find((restored) => restored.owner === owner)?.items;
            expect(itemsOf('zinnia')).toEqual([{ slug: 'rake', name: 'Rake' }]);
            expect(itemsOf('zoe')).toEqual([{ slug: 'hoe', name: 'Hoe' }]);
        });
    });

    it('gives every owner its own folder, the same on every sync', async () => {
        const owners = ['nadia.k', 'nadia k', 'Nadia.K'];
        const works = owners.map((owner) =>
            work(owner, { items: [{ slug: `item-of-${owner}`, name: owner }] }),
        );
        const { push, pull } = makeFolderSync(repoDir);

        await push({ works });
        await push({ works: [...works].reverse() });

        const restored = (await pull()).data.works;
        expect(restoredOwners(restored)).toEqual([...owners].sort());
        for (const owner of owners) {
            const own = restored.find((candidate) => candidate.owner === owner);
            expect(own?.items).toEqual([{ slug: `item-of-${owner}`, name: owner }]);
        }
        expect(readRepoFile('works', 'garden-tools', 'config.json').owner).toBe('nadia k');
        expect(hasFolder('works-by-owner', 'nadia__2e_k', 'garden-tools', 'config.json')).toBe(
            true,
        );
        expect(hasFolder('works-by-owner', '_nadia__2e__k', 'garden-tools', 'config.json')).toBe(
            true,
        );
    });

    describe('a short name that is not a safe folder name', () => {
        let parent: string;
        let accountDir: string;

        beforeEach(() => {
            parent = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-work-folders-parent-'));
            accountDir = path.join(parent, 'account');
            fs.mkdirSync(accountDir);
        });

        afterEach(() => {
            fs.rmSync(parent, { recursive: true, force: true });
        });

        it.each([
            ['".."', '..'],
            ['"../outside"', '../outside'],
            ['with a "/"', 'garden/tools'],
            ['empty', ''],
        ])('never leaves the folder of the account when it is %s', async (_case, slug) => {
            const { push, pull } = makeFolderSync(accountDir);
            const unsafe = (owner: string) => ({ ...work(owner), slug }) as ExportedWork;

            await push({ works: [unsafe('octocat'), unsafe('garden-club'), personal] });

            expect(fs.readdirSync(parent)).toEqual(['account']);
            expect(fs.readdirSync(path.join(accountDir, 'works'))).toEqual(['garden-tools']);
            expect(fs.existsSync(path.join(accountDir, 'works-by-owner'))).toBe(false);
            const { works } = (await pull()).data;
            expect(works.map((restored) => restored.slug)).toEqual(['garden-tools']);
        });

        it('restores no Work from an owner folder whose name reads as an unsafe short name', async () => {
            const { push, pull } = makeFolderSync(accountDir);
            await push({ works: [personal] });
            const crafted = path.join(accountDir, 'works-by-owner', 'garden-club', '__2e__2e_');
            fs.mkdirSync(crafted, { recursive: true });
            fs.writeFileSync(path.join(crafted, 'config.json'), JSON.stringify({ name: 'Up' }));

            const { works } = (await pull()).data;

            expect(works.map((restored) => restored.slug)).toEqual(['garden-tools']);
        });
    });

    it('keeps short names that differ only in capitals in folders of their own', async () => {
        const capitals = [
            { ...work('nadia', { items: [{ slug: 'small', name: 'Small' }] }), slug: 'recipes' },
            {
                ...work('nadia', { items: [{ slug: 'capital', name: 'Capital' }] }),
                slug: 'Recipes',
            },
            {
                ...work('garden-club', { items: [{ slug: 'club', name: 'Club' }] }),
                slug: 'recipes',
            },
        ] as ExportedWork[];
        const { push, pull } = makeFolderSync(repoDir);

        await push({ works: capitals });
        await push({ works: [...capitals].reverse() });

        const restored = (await pull()).data.works;
        const restoredItems = (owner: string, slug: string) =>
            restored.find((candidate) => candidate.owner === owner && candidate.slug === slug)
                ?.items;
        expect(restored).toHaveLength(3);
        expect(restoredItems('nadia', 'recipes')).toEqual([{ slug: 'small', name: 'Small' }]);
        expect(restoredItems('nadia', 'Recipes')).toEqual([{ slug: 'capital', name: 'Capital' }]);
        expect(restoredItems('garden-club', 'recipes')).toEqual([{ slug: 'club', name: 'Club' }]);
    });
});
