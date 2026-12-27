import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import git from 'isomorphic-git';
import * as yaml from 'yaml';
import { DataRepository } from '../generators/data-generator/data-repository';
import { AccountExportService } from './account-export.service';
import { AccountImportService } from './account-import.service';
import type { ExportedWork, ImportResult } from './types';

const AUTHOR = { name: 'Mara', email: 'mara@example.com' };
const ARTICLE = '# Atlas\n\nA long article about the atlas, written by hand.\n';

/** The private step of the import that writes a Work's content into its data repository. */
interface RepoDataImport {
    importWorkRepoData(
        work: unknown,
        exported: ExportedWork,
        user: unknown,
        result: ImportResult,
        target: { mayCreateRepository: boolean; importedFromOwner: string | null },
    ): Promise<void>;
}

/**
 * An item's article taken through an account import and the next export, in a real git
 * repository: Mara moves from one account to another and later on to a third one.
 */
describe('An item article across an account import and the next export, in a real repository', () => {
    let dir: string;

    const gitFacade = {
        cloneOrPull: async () => dir,
        addAll: (_provider: string, repoDir: string) =>
            git.add({ fs, dir: repoDir, filepath: '.' }),
        getStatus: async (_provider: string, repoDir: string) => {
            const matrix = await git.statusMatrix({ fs, dir: repoDir });
            return matrix
                .filter(([, head, workdir, stage]) => head !== workdir || head !== stage)
                .map(([file]) => ({ path: file }));
        },
        getCurrentBranch: async (_provider: string, repoDir: string) => {
            const branch = await git.currentBranch({ fs, dir: repoDir });
            return branch ?? null;
        },
        resolveRef: (_provider: string, repoDir: string, ref: string) =>
            git.resolveRef({ fs, dir: repoDir, ref }).catch(() => null),
        commit: (_provider: string, repoDir: string, message: string) =>
            git.commit({ fs, dir: repoDir, message, author: AUTHOR }),
        push: async () => undefined,
    };

    const work = {
        id: 'work-1',
        slug: 'atlases',
        userId: 'user-1',
        gitProvider: 'github',
        getRepoOwner: () => 'mara',
        getDataRepo: () => 'atlases-data',
    };

    const user = { id: 'user-1', username: 'mara', email: 'mara@example.com' };

    beforeEach(async () => {
        dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'account-item-articles-'));
        await git.init({ fs, dir, defaultBranch: 'main' });
    });

    afterEach(async () => {
        await fs.promises.rm(dir, { recursive: true, force: true });
    });

    function atlas(markdown?: string) {
        return {
            name: 'Atlas',
            slug: 'atlas',
            description: 'Maps of every country',
            source_url: 'https://example.com/atlas',
            category: 'maps',
            tags: [],
            markdown,
        };
    }

    async function importItems(items: ReturnType<typeof atlas>[]): Promise<ImportResult> {
        const unused = {} as never;
        const importer = new AccountImportService(
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            gitFacade as never,
            unused,
        ) as unknown as RepoDataImport;
        const result = { warnings: [], errors: [] } as unknown as ImportResult;
        const exported = {
            slug: 'atlases',
            gitProvider: 'github',
            items,
        } as unknown as ExportedWork;
        await importer.importWorkRepoData(work, exported, user, result, {
            mayCreateRepository: false,
            importedFromOwner: null,
        });
        return result;
    }

    async function exportedItems() {
        const unused = {} as never;
        const exporter = new AccountExportService(
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            gitFacade as never,
        );
        const content = await exporter.readWorkRepoContent(work);
        return content.items;
    }

    it('exports an imported item with its article', async () => {
        const result = await importItems([atlas(ARTICLE)]);

        expect(result.warnings).toEqual([]);
        const items = await exportedItems();
        expect(items).toHaveLength(1);
        expect(items[0].markdown).toBe(ARTICLE);
    });

    it('writes an imported article to the yml and to its own file, as the generator does', async () => {
        await importItems([atlas(ARTICLE)]);

        const itemDir = path.join(dir, 'data', 'atlas');
        const yml = yaml.parse(fs.readFileSync(path.join(itemDir, 'atlas.yml'), 'utf-8'));
        expect(yml.markdown).toBe(ARTICLE);
        expect(fs.readFileSync(path.join(itemDir, 'atlas.md'), 'utf-8')).toBe(ARTICLE);
    });

    it('exports an item an earlier import wrote with its article only in its own file', async () => {
        const data = await DataRepository.create(dir);
        await data.ensureWorksExist();
        const { markdown: _article, ...withoutArticle } = atlas(ARTICLE);
        await data.createItemDir(withoutArticle as never);
        await data.writeItem(withoutArticle as never);
        await data.writeItemMarkdown(withoutArticle as never, ARTICLE);

        const items = await exportedItems();

        expect(items[0].markdown).toBe(ARTICLE);
    });

    it('keeps the article an item holds in its yml', async () => {
        const data = await DataRepository.create(dir);
        await data.ensureWorksExist();
        await data.createItemDir(atlas() as never);
        await data.writeItem(atlas('# From the yml') as never);
        await data.writeItemMarkdown(atlas() as never, '# From the file');

        const items = await exportedItems();

        expect(items[0].markdown).toBe('# From the yml');
    });
});
