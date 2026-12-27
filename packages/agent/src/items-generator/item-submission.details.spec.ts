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
        service = new ItemSubmissionService(gitFacade as never, {} as never);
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
            updated_at: expect.anything(),
        });
        expect(commits).toEqual(['Update Corner Cafe details']);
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

    it('never touches a page text somebody wrote', async () => {
        const article = '# Cornre Cafe\n\nWe went there twice.\n\nIt was good both times.\n';
        await storedItem(CORNER_CAFE, article);

        await change({ name: 'Corner Cafe' });

        expect(await articleNow()).toBe(article);
    });
});
