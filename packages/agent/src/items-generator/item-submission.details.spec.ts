import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DataRepository } from '../generators/data-generator/data-repository';
import type { UpdateItemDto } from './dto';
import { ItemSubmissionService } from './item-submission.service';

const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

const CORNER_CAFE = [
    'name: Cornre Cafe',
    'description: Coffee and cake',
    'source_url: https://example.com/corner',
    'category: restaurants',
    'tags: [coffee]',
    'collection: old-town',
    'price: "$4"',
    'health: { status: healthy }',
    'images: [https://example.com/a.png, https://example.com/b.png]',
    'subtitle: A key of the template',
].join('\n');

/** An item that is there already gets another name, description, category, brand or image. */
describe('ItemSubmissionService, the details of an item', () => {
    let dir: string;
    let commits: string[];
    let service: ItemSubmissionService;

    const work = {
        id: 'work-1',
        slug: 'coffee-shops',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        getDataRepo: () => 'coffee-shops-data',
        getRepoOwner: () => 'acme',
        resolveCommitter: () => AUTHOR,
    };

    const gitFacade = {
        cloneOrPull: async () => dir,
        getMainBranch: async () => 'main',
        switchBranch: async (_provider: string, _dir: string, branch: string) => branch,
        getCurrentBranch: async () => 'main',
        add: async () => undefined,
        addAll: async () => undefined,
        commit: async (_provider: string, _dir: string, message: string) => {
            commits.push(message);
        },
        push: async () => undefined,
        resolveRef: async () => null,
        removeLocalDir: async () => undefined,
        createPullRequest: jest.fn(),
    };

    beforeEach(async () => {
        dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'item-details-'));
        commits = [];
        const noScreenshots = { isAvailable: () => false };
        service = new ItemSubmissionService(gitFacade as never, noScreenshots as never);
    });

    afterEach(async () => {
        await fs.promises.rm(dir, { recursive: true, force: true });
    });

    async function storedItem(yaml: string, article?: string) {
        const folder = path.join(dir, 'data', 'cornre-cafe');
        await fs.promises.mkdir(folder, { recursive: true });
        await fs.promises.writeFile(path.join(folder, 'cornre-cafe.yml'), yaml);
        if (article !== undefined) {
            await fs.promises.writeFile(path.join(folder, 'cornre-cafe.md'), article);
        }
    }

    function change(details: Omit<UpdateItemDto, 'item_slug'>) {
        const sent = { item_slug: 'cornre-cafe', ...details };
        return service.updateItem(work as never, { id: 'user-1' } as never, sent);
    }

    const itemNow = async () => (await DataRepository.create(dir)).getItem('cornre-cafe');
    const articleNow = async () => (await DataRepository.create(dir)).getMarkdown('cornre-cafe');

    it('corrects a name and leaves the slug and everything else alone', async () => {
        await storedItem(CORNER_CAFE);

        const result = await change({ name: 'Corner Cafe' });

        expect(result).toMatchObject({
            status: 'success',
            item_name: 'Corner Cafe',
            item_slug: 'cornre-cafe',
        });
        expect(await itemNow()).toEqual({
            slug: 'cornre-cafe',
            name: 'Corner Cafe',
            description: 'Coffee and cake',
            source_url: 'https://example.com/corner',
            category: 'restaurants',
            tags: ['coffee'],
            collection: 'old-town',
            price: '$4',
            health: { status: 'healthy' },
            images: ['https://example.com/a.png', 'https://example.com/b.png'],
            subtitle: 'A key of the template',
            edited_fields: ['name'],
            updated_at: expect.anything(),
        });
        expect(commits).toEqual(['Update Corner Cafe details']);
    });

    it('lists the fields somebody changed by hand, once each and only the changed ones', async () => {
        await storedItem(CORNER_CAFE);

        await change({ collection: '', name: 'Cornre Cafe' });
        const result = await change({ collection: '', featured: true, price: null });

        expect(result.edited_fields).toEqual(['collection', 'featured', 'price']);
        expect((await itemNow())?.edited_fields).toEqual(['collection', 'featured', 'price']);
    });

    it('moves an item to another category in the form the item stores it', async () => {
        await storedItem(CORNER_CAFE);

        await change({ categories: ['cafes'] });
        expect((await itemNow())?.category).toBe('cafes');

        await change({ categories: ['cafes', ' bakeries ', 'cafes'] });
        expect((await itemNow())?.category).toEqual(['cafes', 'bakeries']);

        await change({ categories: ['bakeries'] });
        expect((await itemNow())?.category).toEqual(['bakeries']);
    });

    it('takes a brand, a logo and the images away when they are sent empty', async () => {
        const brand = 'brand: { id: acme, name: Acme, logo_url: https://example.com/logo.png }';
        await storedItem(`${CORNER_CAFE}\n${brand}`);

        await change({ brand: 'Acme Coffee' });
        expect((await itemNow())?.brand).toEqual({
            id: 'acme',
            name: 'Acme Coffee',
            logo_url: 'https://example.com/logo.png',
        });

        await change({ brand_logo_url: '' });
        expect((await itemNow())?.brand).toEqual({ id: 'acme', name: 'Acme Coffee' });

        await change({ brand: '', images: [] });
        const item = await itemNow();
        expect(item?.brand).toBeUndefined();
        expect(item?.images).toEqual([]);
    });

    it('writes the new name into a page text that was only made from the item', async () => {
        const link = '[https://example.com/corner](https://example.com/corner)';
        await storedItem(CORNER_CAFE, `# Cornre Cafe\n\nCoffee and cake\n\n${link}`);

        await change({ name: 'Corner Cafe', description: 'Coffee, cake and tea' });

        expect(await articleNow()).toBe(`# Corner Cafe\n\nCoffee, cake and tea\n\n${link}`);
        expect((await itemNow())?.markdown).toBeUndefined();
    });

    it('writes the new name of a post without a link, and prints no link', async () => {
        const post = CORNER_CAFE.replace('https://example.com/corner', '/blog/cornre-cafe');
        await storedItem(post, '# Cornre Cafe\n\nCoffee and cake');

        const sent = { item_slug: 'cornre-cafe', name: 'Corner Cafe' };
        const blog = { ...work, kind: 'blog' };
        await service.updateItem(blog as never, { id: 'user-1' } as never, sent);

        expect(await articleNow()).toBe('# Corner Cafe\n\nCoffee and cake');
    });

    describe('the collection of an item', () => {
        const COLLECTIONS =
            '- { id: old-town, name: Old Town }\n- { id: By-The-Sea, name: By the Sea }';

        beforeEach(async () => {
            await fs.promises.writeFile(path.join(dir, 'collections.yml'), COLLECTIONS);
            await storedItem(CORNER_CAFE);
        });

        const collectionNow = async () => (await itemNow())?.collection;

        it('is changed, and taken away with an empty text', async () => {
            await change({ collection: 'by-the-sea' });
            expect(await collectionNow()).toBe('By-The-Sea');
            expect(commits).toEqual(['Update Cornre Cafe details']);

            await change({ collection: '' });
            expect(await itemNow()).not.toHaveProperty('collection');
        });

        it('stays when an update does not name one', async () => {
            await change({ featured: true });
            expect(await collectionNow()).toBe('old-town');
        });

        it('is refused when the Work does not have it, before anything is written', async () => {
            const result = await change({ name: 'Corner Cafe', collection: 'rooftops' });

            expect(result).toMatchObject({
                status: 'error',
                message: expect.stringContaining('no collection "rooftops"'),
            });
            expect(await itemNow()).toMatchObject({ name: 'Cornre Cafe', collection: 'old-town' });
            expect(commits).toEqual([]);
        });

        it('can be given with a new item, which is refused when the Work does not have it', async () => {
            const lighthouse = {
                name: 'Lighthouse',
                description: 'Tea with a view',
                source_url: 'https://example.com/lighthouse',
                category: 'cafes',
                pay_and_publish_now: true,
            };
            const submit = (collection: string) =>
                service.submitItem(work as never, { id: 'user-1' } as never, {
                    ...lighthouse,
                    collection,
                });

            expect(await submit('rooftops')).toMatchObject({ status: 'error' });
            expect(commits).toEqual([]);

            const added = await submit('by-the-sea');
            expect(added).toMatchObject({
                status: 'success',
                item: { slug: 'lighthouse', collection: 'By-The-Sea' },
            });
        });
    });

    it('answers a refused price with a code, for a new item and for one that is there', async () => {
        const store = { ...work, kind: 'store' };
        const user = { id: 'user-1' };
        await storedItem(CORNER_CAFE);

        const changed = await service.updateItem(store as never, user as never, {
            item_slug: 'cornre-cafe',
            price: 'cheap',
        });
        const added = await service.submitItem(store as never, user as never, {
            name: 'Mug',
            description: 'A mug',
            source_url: 'https://example.com/mug',
            category: 'cafes',
            price: 'cheap',
        });

        const refusal = {
            status: 'error',
            message: expect.stringContaining('needs a number or a currency sign'),
            refusal_code: 'price_not_valid',
        };
        expect(changed).toMatchObject(refusal);
        expect(added).toMatchObject(refusal);
        expect(commits).toEqual([]);
    });

    it('never touches a page text somebody wrote', async () => {
        const article = '# Cornre Cafe\n\nWe went there twice.\n\nIt was good both times.\n';
        await storedItem(CORNER_CAFE, article);

        await change({ name: 'Corner Cafe' });

        expect(await articleNow()).toBe(article);
    });
});
