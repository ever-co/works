import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import git from 'isomorphic-git';
import { DataRepository } from '../generators/data-generator/data-repository';
import { ItemSubmissionService } from './item-submission.service';

const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

/** New items written into a real git repository, one after the other. */
describe('ItemSubmissionService, in a real repository', () => {
    let dir: string;
    let service: ItemSubmissionService;

    const work = {
        id: 'work-1',
        slug: 'field-notes',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        getDataRepo: () => 'field-notes-data',
        getRepoOwner: () => 'acme',
        resolveCommitter: () => AUTHOR,
    };

    const gitFacade = {
        cloneOrPull: async () => dir,
        getMainBranch: async () => 'main',
        getCurrentBranch: (_provider: string, repoDir: string) =>
            git.currentBranch({ fs, dir: repoDir }).then((branch) => branch ?? null),
        switchBranch: async (_provider: string, _dir: string, branch: string) => branch,
        add: (_provider: string, repoDir: string, filepath: string) =>
            git.add({ fs, dir: repoDir, filepath }),
        addAll: (_provider: string, repoDir: string, { paths }: { paths: string[] }) =>
            Promise.all(paths.map((filepath) => git.add({ fs, dir: repoDir, filepath }))),
        commit: (_provider: string, repoDir: string, message: string) =>
            git.commit({ fs, dir: repoDir, message, author: AUTHOR }),
        push: async () => undefined,
        resolveRef: (_provider: string, repoDir: string, ref: string) =>
            git.resolveRef({ fs, dir: repoDir, ref }).catch(() => null),
        removeLocalDir: async () => undefined,
    };

    beforeEach(async () => {
        dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'item-submission-'));
        await git.init({ fs, dir, defaultBranch: 'main' });
        service = new ItemSubmissionService(
            gitFacade as never,
            { isAvailable: () => false, capture: jest.fn() } as never,
        );
    });

    afterEach(async () => {
        await fs.promises.rm(dir, { recursive: true, force: true });
    });

    async function submit(name: string, sourceUrl: string, more: Record<string, unknown> = {}) {
        const item = {
            name,
            description: `About ${name}`,
            source_url: sourceUrl,
            category: 'notes',
            pay_and_publish_now: true,
            ...more,
        };
        return service.submitItem(work as never, { id: 'user-1' } as never, item as never);
    }

    async function committedItems(): Promise<Record<string, string>> {
        const files = await git.listFiles({ fs, dir, ref: 'HEAD' });
        const slugs = files
            .filter((file) => /^data\/.+\.yml$/.test(file))
            .map((file) => path.basename(file, '.yml'));
        const repository = await DataRepository.create(dir);
        const items = await Promise.all(slugs.map((slug) => repository.getItem(slug)));
        return Object.fromEntries(items.map((item) => [item?.slug, item?.name]));
    }

    it.each([
        ['メモ', '地図'],
        ['Новая заметка', 'Старая заметка'],
        ['ملاحظة جديدة', 'خريطة'],
    ])('keeps "%s" when "%s" is added after it', async (first, second) => {
        const one = await submit(first, 'https://example.com/one');
        const two = await submit(second, 'https://example.com/two');

        expect(one.status).toBe('success');
        expect(two.status).toBe('success');
        expect(Object.values(await committedItems()).sort()).toEqual([first, second].sort());
    });

    it('keeps an item when another one with the same name comes from another source', async () => {
        const one = await submit('Atlas', 'https://example.com/one');
        const two = await submit('Atlas', 'https://example.com/two');

        expect(one.item_slug).toBe('atlas');
        expect(two.item_slug).toBe('atlas-2');
        expect(await committedItems()).toEqual({ atlas: 'Atlas', 'atlas-2': 'Atlas' });
    });

    it.each([
        ['Notepad', 'Notepad++', 'notepad-2'],
        ['Disney', 'Disney+', 'disney-2'],
        ['C', 'C#', 'c-2'],
        ['AI 検索', 'AI 翻訳', 'ai--2'],
    ])('keeps "%s" when "%s" from the same page is added', async (first, second, slug) => {
        await submit(first, 'https://example.com/list');
        const two = await submit(second, 'https://example.com/list');

        expect(two.item_slug).toBe(slug);
        expect(Object.values(await committedItems()).sort()).toEqual([first, second].sort());
    });

    it('takes the next free name when a slug that was asked for belongs to another item', async () => {
        await submit('Atlas', 'https://example.com/one', { slug: 'maps' });
        const two = await submit('Globe', 'https://example.com/two', { slug: 'maps' });

        expect(two.item_slug).toBe('maps-2');
        expect(await committedItems()).toEqual({ maps: 'Atlas', 'maps-2': 'Globe' });
    });

    it('writes an item that is sent again from the same source to its own place', async () => {
        await submit('Atlas', 'https://example.com/one');
        const again = await submit('Atlas', 'https://example.com/one', {
            description: 'A better text',
        });

        expect(again.item_slug).toBe('atlas');
        const repository = await DataRepository.create(dir);
        expect((await repository.getItem('atlas'))?.description).toBe('A better text');
        expect(await committedItems()).toEqual({ atlas: 'Atlas' });
    });

    it('knows the source again when only the host is in capitals or a slash ends it', async () => {
        await submit('Atlas', 'https://example.com/maps');
        const again = await submit('Atlas', 'https://EXAMPLE.com/maps/');

        expect(again.item_slug).toBe('atlas');
        expect(await committedItems()).toEqual({ atlas: 'Atlas' });
    });

    it('takes an item without a source for the same one only when all of it is the same', async () => {
        const one = await submit('Atlas', '');
        const repeated = await submit('Atlas', '');
        const other = await submit('Atlas', '', { description: 'A book' });

        expect([one.item_slug, repeated.item_slug]).toEqual(['atlas', 'atlas']);
        expect(other.item_slug).toBe('atlas-2');
    });

    it('gives two calls at the same moment two slugs', async () => {
        const results = await Promise.all([
            submit('Atlas', 'https://example.com/one'),
            submit('Atlas', 'https://example.com/two'),
        ]);

        const slugs = results.map((result) => result.item_slug);
        expect(slugs.sort()).toEqual(['atlas', 'atlas-2']);
        const repository = await DataRepository.create(dir);
        const sources = (await repository.getItems()).map((item) => item?.source_url);
        expect(sources.sort()).toEqual(['https://example.com/one', 'https://example.com/two']);
    });

    describe('an item that is replaced', () => {
        const REPLACE = { slug: 'atals', replace_existing: true };

        async function existingItem(yaml: string, article?: string) {
            const folder = path.join(dir, 'data', 'atals');
            await fs.promises.mkdir(folder, { recursive: true });
            await fs.promises.writeFile(path.join(folder, 'atals.yml'), yaml);
            if (article !== undefined) {
                await fs.promises.writeFile(path.join(folder, 'atals.md'), article);
            }
        }

        const articleOf = async () => (await DataRepository.create(dir)).getMarkdown('atals');
        const itemNow = async () => (await DataRepository.create(dir)).getItem('atals');

        const ATALS = [
            'name: Atals',
            'description: About Atals',
            'source_url: https://example.com/one',
            'category: notes',
            'tags: [maps]',
            'collection: europe',
            'price: "$10"',
            'relations: [{ type: similar, slug: globe }]',
            'badges: { license: MIT }',
            'health: { status: healthy }',
            'subtitle: A key of the template',
        ].join('\n');

        it('keeps what a submission cannot carry', async () => {
            await existingItem(ATALS, '# Atlas\n\nA long article.\n');

            const result = await submit('Atlas', 'https://example.com/one', REPLACE);

            expect(result).toMatchObject({ status: 'success', item_slug: 'atals', replaced: true });
            expect(await itemNow()).toMatchObject({
                name: 'Atlas',
                collection: 'europe',
                price: '$10',
                relations: [{ type: 'similar', slug: 'globe' }],
                badges: { license: 'MIT' },
                health: { status: 'healthy' },
                subtitle: 'A key of the template',
            });
            expect(await articleOf()).toBe('# Atlas\n\nA long article.\n');
        });

        it('keeps what the submission left out', async () => {
            await existingItem(
                `${ATALS}\nbrand: Maps Ltd\nfeatured: true\norder: 3\nimages: [a.png]`,
            );

            await submit('Atlas', 'https://example.com/one', REPLACE);

            expect(await itemNow()).toMatchObject({
                name: 'Atlas',
                tags: ['maps'],
                brand: 'Maps Ltd',
                featured: true,
                order: 3,
                images: ['a.png'],
            });
        });

        it('writes what was sent, an empty list too', async () => {
            await existingItem(`${ATALS}\nfeatured: true\nimages: [a.png]`);

            const sent = { ...REPLACE, tags: [], images: ['b.png'], featured: false };
            await submit('Atlas', 'https://example.com/one', sent);

            const item = await itemNow();
            expect(item?.tags).toEqual([]);
            expect(item?.images).toEqual(['b.png']);
            expect(item?.featured).toBe(false);
        });

        it('removes the value of a field that was sent as null', async () => {
            await existingItem(
                `${ATALS}\norder: 3\nbrand: Acme\nbrand_logo_url: https://example.com/logo.png`,
            );

            const sent = { ...REPLACE, order: null, brand: null, brand_logo_url: null };
            await submit('Atlas', 'https://example.com/one', sent);

            const item = await itemNow();
            expect(item?.order ?? null).toBeNull();
            expect(item?.brand ?? null).toBeNull();
            expect(item?.brand_logo_url ?? null).toBeNull();
        });

        it('checks a new source again', async () => {
            await existingItem(`${ATALS}\nsource_validation: { status: valid }`);

            await submit('Atlas', 'https://example.com/two', REPLACE);

            const item = await itemNow();
            expect(item?.health).toEqual({ status: 'unchecked' });
            expect(item?.source_validation).toBeUndefined();
        });

        it('keeps the article that is only in the .yml file', async () => {
            await existingItem(`${ATALS}\nmarkdown: A long article.`);

            await submit('Atlas', 'https://example.com/one', REPLACE);

            expect((await itemNow())?.markdown).toBe('A long article.');
            expect(await articleOf()).toBe('A long article.');
        });

        it('writes the article that was sent', async () => {
            await existingItem(ATALS, 'A long article.');

            await submit('Atlas', 'https://example.com/one', { ...REPLACE, markdown: 'New.' });

            expect((await itemNow())?.markdown).toBe('New.');
            expect(await articleOf()).toBe('New.');
        });

        it('makes the two default lines again from the new name', async () => {
            await submit('Atals', 'https://example.com/one');

            await submit('Atlas', 'https://example.com/one', REPLACE);

            expect(await articleOf()).toMatch(/^# Atlas\n/);
        });

        it('knows the default lines of a generated item too', async () => {
            const link = '[https://example.com/a\\_b](https://example.com/a_b)';
            await existingItem(ATALS, `# Atals\n\nAbout Atals\n\n${link}`);

            await submit('Atlas', 'https://example.com/one', REPLACE);

            expect(await articleOf()).toMatch(/^# Atlas\n/);
        });

        it('does not store the default lines of the old name', async () => {
            const oldLines =
                '# Atals\\n\\nAbout Atals\\n\\n[https://example.com/one](https://example.com/one)';
            await existingItem(`${ATALS}\nmarkdown: "${oldLines}"`);

            await submit('Atlas', 'https://example.com/one', REPLACE);

            expect((await itemNow())?.markdown).toBeUndefined();
            expect(await articleOf()).toMatch(/^# Atlas\n/);
        });

        it('knows an item without a source again when only the default lines are stored', async () => {
            await submit('atals', '');
            const file = path.join(dir, 'data', 'atals', 'atals.yml');
            await fs.promises.appendFile(file, 'markdown: "# atals\\n\\nAbout atals\\n\\n[]()"\n');

            const again = await submit('atals', '');

            expect(again).toMatchObject({ item_slug: 'atals', replaced: true });
        });

        it('keeps the same things when an item is only sent again', async () => {
            await existingItem(ATALS.replaceAll('Atals', 'atals'), 'A long article.');

            const again = await submit('atals', 'https://example.com/one');

            expect(again).toMatchObject({ item_slug: 'atals', replaced: true });
            expect((await itemNow())?.collection).toBe('europe');
            expect(await articleOf()).toBe('A long article.');
        });
    });

    describe('written by hand, without a link', () => {
        const LATER = { slug: 'weekly-notes', replace_existing: true };

        async function write(kind: string, more: Record<string, unknown> = {}) {
            const entry = {
                name: 'Weekly notes',
                description: 'What happened this week',
                category: 'notes',
                pay_and_publish_now: true,
                ...more,
            };
            return service.submitItem(
                { ...work, kind } as never,
                { id: 'user-1' } as never,
                entry as never,
            );
        }

        const stored = async (slug: string) => (await DataRepository.create(dir)).getItem(slug);
        const articleOf = async (slug: string) =>
            (await DataRepository.create(dir)).getMarkdown(slug);

        it.each([
            ['blog', '/blog/weekly-notes'],
            ['website', '/pages/weekly-notes'],
            ['knowledge-base', '/pages/weekly-notes'],
        ])('gives an entry of a %s its own page as link', async (kind, page) => {
            const result = await write(kind);

            expect(result).toMatchObject({ status: 'success', item_slug: 'weekly-notes' });
            expect(result.item?.source_url).toBe(page);
            expect((await stored('weekly-notes'))?.source_url).toBe(page);
            expect(await articleOf('weekly-notes')).toBe(
                '# Weekly notes\n\nWhat happened this week',
            );
        });

        it.each(['directory', 'store', 'awesome-repo', undefined])(
            'still asks for the link in a %s Work, and writes nothing',
            async (kind) => {
                const result = await write(kind as string);

                expect(result.status).toBe('error');
                expect(result.message).toContain('source_url is required');
                expect(await stored('weekly-notes').catch(() => null)).toBeNull();
            },
        );

        it('keeps the first post when another one gets the same title', async () => {
            await write('blog', { markdown: 'March.' });
            const second = await write('blog', { markdown: 'April.' });

            expect(second.item_slug).toBe('weekly-notes-2');
            expect((await stored('weekly-notes-2'))?.source_url).toBe('/blog/weekly-notes-2');
            expect(await articleOf('weekly-notes')).toBe('March.');
        });

        it('takes the same post for the same one when it is only sent twice', async () => {
            await write('blog', { markdown: 'March.' });
            const again = await write('blog', { markdown: 'March.' });

            expect(again).toMatchObject({ item_slug: 'weekly-notes', replaced: true });
        });

        it('keeps the link of a post that is replaced without one', async () => {
            await write('blog', { source_url: 'https://example.com/one' });
            await write('blog', { ...LATER, name: 'Weekly note' });

            const post = await stored('weekly-notes');
            expect(post).toMatchObject({
                name: 'Weekly note',
                source_url: 'https://example.com/one',
            });
        });
    });

    describe('the price of a product', () => {
        const PAGE = 'https://example.com/mug';

        async function addMug(kind: string, more: Record<string, unknown> = {}) {
            const mug = {
                name: 'Mug',
                description: 'A mug',
                source_url: PAGE,
                category: 'kitchen',
                pay_and_publish_now: true,
                ...more,
            };
            return service.submitItem(
                { ...work, kind } as never,
                { id: 'user-1' } as never,
                mug as never,
            );
        }

        const change = (kind: string, price: string | null) =>
            service.updateItem({ ...work, kind } as never, { id: 'user-1' } as never, {
                item_slug: 'mug',
                price,
            });

        const mugNow = async () => (await DataRepository.create(dir)).getItem('mug');

        it('is added, changed and taken away in a store', async () => {
            await addMug('store', { price: ' $24.00 ' });
            expect((await mugNow())?.price).toBe('$24.00');

            const changed = await change('store', '$26.00');
            expect(changed.status).toBe('success');
            expect(await mugNow()).toMatchObject({ name: 'Mug', price: '$26.00' });

            await change('store', null);
            expect(await mugNow()).not.toHaveProperty('price');
        });

        it('stays when the product is sent again without one', async () => {
            await addMug('store', { price: '$24.00' });
            await addMug('store', { description: 'A blue mug' });

            expect(await mugNow()).toMatchObject({ description: 'A blue mug', price: '$24.00' });
        });

        it('changes nothing when it is no price', async () => {
            await addMug('store', { price: '$24.00' });

            const result = await change('store', 'cheap');

            expect(result.status).toBe('error');
            expect(result.message).toContain('price needs a number or a currency sign');
            expect((await mugNow())?.price).toBe('$24.00');
        });

        it('cannot be set in any other Work', async () => {
            const added = await addMug('directory', { price: '$24.00' });
            expect(added).toMatchObject({ status: 'error' });
            expect(added.message).toContain('price can only be set for a product of a store');

            await addMug('directory');
            const changed = await change('directory', '$24.00');
            expect(changed.status).toBe('error');
        });
    });

    it('leaves an item alone whose file has the older .yaml ending', async () => {
        const folder = path.join(dir, 'data', 'atlas');
        await fs.promises.mkdir(folder, { recursive: true });
        const olderFile = path.join(folder, 'atlas.yaml');
        const content = 'name: Atlas\nsource_url: https://example.com/one\n';
        await fs.promises.writeFile(olderFile, content);

        const two = await submit('Atlas', 'https://example.com/two');

        expect(two.item_slug).toBe('atlas-2');
        expect(await fs.promises.readFile(olderFile, 'utf-8')).toBe(content);
        expect(fs.existsSync(path.join(folder, 'atlas.yml'))).toBe(false);
    });

    it('writes over the item with the slug when the caller asks for it', async () => {
        await submit('Atals', 'https://example.com/one', { slug: 'atlas' });
        const corrected = await submit('Atlas', 'https://example.com/two', {
            slug: 'atlas',
            replace_existing: true,
        });

        expect(corrected).toMatchObject({ status: 'success', item_slug: 'atlas', replaced: true });
        expect(await committedItems()).toEqual({ atlas: 'Atlas' });
    });

    it('goes by the name when the item to write over is named without a slug', async () => {
        await submit('Atlas', 'https://example.com/one');
        const moved = await submit('Atlas', 'https://example.com/two', { replace_existing: true });

        expect(moved).toMatchObject({ item_slug: 'atlas', replaced: true });
        expect(await committedItems()).toEqual({ atlas: 'Atlas' });
    });

    it('reaches an item whose slug is only a hyphen', async () => {
        const folder = path.join(dir, 'data', '-');
        await fs.promises.mkdir(folder, { recursive: true });
        await fs.promises.writeFile(path.join(folder, '-.yml'), 'name: Новая заметка\n');

        const corrected = await submit('Новая карта', 'https://example.com/one', {
            slug: '-',
            replace_existing: true,
        });

        expect(corrected).toMatchObject({ item_slug: '-', replaced: true });
    });

    it('adds the item when there is none to write over', async () => {
        const added = await submit('Atlas', 'https://example.com/one', { replace_existing: true });

        expect(added).toMatchObject({ status: 'success', item_slug: 'atlas', replaced: false });
    });

    it('says that a corrected name without that wish became a second item', async () => {
        await submit('Atals', 'https://example.com/one', { slug: 'atlas' });
        const second = await submit('Atlas', 'https://example.com/one', { slug: 'atlas' });

        expect(second).toMatchObject({ item_slug: 'atlas-2', replaced: false });
        expect(await committedItems()).toEqual({ atlas: 'Atals', 'atlas-2': 'Atlas' });
    });

    it('gives a name without Latin letters the same slug every time', async () => {
        const one = await submit('メモ', 'https://example.com/one');
        const again = await submit('メモ', 'https://example.com/one');

        expect(one.item_slug).toMatch(/^item-[a-z0-9]+$/);
        expect(again.item_slug).toBe(one.item_slug);
    });
});
