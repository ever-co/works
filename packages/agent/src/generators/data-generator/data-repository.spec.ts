import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DataRepository, RuntimeYamlCompatibilityError } from './data-repository';
import { cpuMsAsync } from '../../../test/cpu-time';

describe('DataRepository', () => {
    afterEach(async () => {
        jest.restoreAllMocks();
    });

    describe('site content (site.yml)', () => {
        const repoWith = async (content?: string) => {
            const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-site-'));
            if (content !== undefined) {
                await fs.writeFile(path.join(repoDir, 'site.yml'), content, 'utf-8');
            }
            return DataRepository.create(repoDir);
        };

        it('answers null when the Work has no site copy (every directory Work)', async () => {
            await expect((await repoWith()).getSiteContent()).resolves.toBeNull();
        });

        it('round-trips what it writes', async () => {
            const repository = await repoWith();
            await repository.writeSiteContent({ version: 1, kind: 'blog', name: 'Rooted' });
            await expect(repository.getSiteContent()).resolves.toEqual({
                version: 1,
                kind: 'blog',
                name: 'Rooted',
            });
        });

        it('answers null for a file that is not a mapping', async () => {
            await expect(
                (await repoWith('- just\n- a list\n')).getSiteContent(),
            ).resolves.toBeNull();
        });

        it('fails loudly, naming the file, when site.yml no longer parses', async () => {
            await expect((await repoWith('name: [unclosed\n')).getSiteContent()).rejects.toThrow(
                /site\.yml in the data repository is not valid YAML/,
            );
        });

        it.each([
            ['an alias into its own anchor', 'version: 1\nname: Kiln\nhero: &a\n  self: *a\n'],
            [
                'a YAML 1.1 merge key into its own anchor',
                '%YAML 1.1\n---\nversion: 1\nhero: &a {<<: *a}\n',
            ],
        ])(
            'refuses a site.yml with %s, naming the reason, without overflowing',
            async (_label, text) => {
                await expect((await repoWith(text)).getSiteContent()).rejects.toThrow(
                    /site\.yml in the data repository cannot be read.*recursive alias/,
                );
            },
        );
    });

    describe('settings (.works/works.yml)', () => {
        const repoWithConfig = async (content: string) => {
            const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-config-'));
            await fs.mkdir(path.join(repoDir, '.works'), { recursive: true });
            await fs.writeFile(path.join(repoDir, '.works', 'works.yml'), content, 'utf-8');
            return { repoDir, repository: await DataRepository.create(repoDir) };
        };

        const spyWarn = () =>
            jest
                .spyOn(
                    (DataRepository as unknown as { logger: { warn: () => void } }).logger,
                    'warn',
                )
                .mockImplementation(() => undefined);

        it.each([
            [
                'an alias into its own anchor',
                'name: Kiln\ncompany_name: Kiln Ltd\nspec: &a\n  kind: blog\n  self: *a\n',
                { kind: 'blog' },
                'spec.self',
            ],
            [
                'a YAML 1.1 merge key into its own anchor',
                '%YAML 1.1\n---\nname: Kiln\ncompany_name: Kiln Ltd\nspec: &a {<<: *a}\n',
                {},
                'spec.<<',
            ],
        ])(
            'reads a works.yml with %s without it, with a warning, and keeps the rest',
            async (_label, text, spec, at) => {
                const warn = spyWarn();
                const { repoDir, repository } = await repoWithConfig(text);

                const config = (await repository.getConfig()) as Record<string, unknown>;

                expect(config).toMatchObject({ name: 'Kiln', company_name: 'Kiln Ltd', spec });
                expect(warn).toHaveBeenCalledWith(
                    expect.stringMatching(
                        new RegExp(
                            `^\\.works[\\\\/]works\\.yml has a YAML alias .* at ${at.replace('.', '\\.')};`,
                        ),
                    ),
                );
                // The run's write puts the file back without it: the next read is clean.
                await repository.mergeConfig({});
                warn.mockClear();
                const reread = await DataRepository.create(repoDir).then((r) => r.getConfig());
                expect(reread).toMatchObject({ name: 'Kiln', company_name: 'Kiln Ltd', spec });
                expect(warn).not.toHaveBeenCalled();
            },
        );

        it('ignores a works.yml whose aliases expand beyond any real file: the run goes on with the defaults', async () => {
            const warn = spyWarn();
            const { repository } = await repoWithConfig(
                [
                    'name: Kiln',
                    'a: &a [x, x, x, x, x, x, x, x, x, x]',
                    'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]',
                    'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]',
                    'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]',
                    '',
                ].join('\n'),
            );

            const config = await repository.getConfig();

            expect(config).not.toHaveProperty('name', 'Kiln');
            expect(warn).toHaveBeenCalledWith(
                expect.stringMatching(/expands its aliases beyond any real file; it is ignored/),
            );
        });

        it('still fails on a works.yml that is not YAML at all', async () => {
            const { repository } = await repoWithConfig('name: [unclosed\n');

            await expect(repository.getConfig()).rejects.toThrow();
        });

        it('merges a config that refers to itself without overflowing, and reads it back', async () => {
            spyWarn();
            const { repoDir, repository } = await repoWithConfig('name: Kiln\n');
            const cyclic: Record<string, unknown> = { company_name: 'Kiln' };
            cyclic.self = cyclic;

            await expect(
                repository.mergeConfig(
                    cyclic as unknown as Parameters<DataRepository['mergeConfig']>[0],
                ),
            ).resolves.toBeUndefined();
            // Written with an alias into its own anchor; read back without it.
            const reread = (await DataRepository.create(repoDir).then((r) =>
                r.getConfig(),
            )) as Record<string, unknown>;
            expect(reread).toMatchObject({ name: 'Kiln', company_name: 'Kiln' });
            // A plain tree again, whatever the merge kept of the cycle.
            expect(() => JSON.stringify(reread)).not.toThrow();
        });
    });

    it('parses item YAML with duplicate keys by keeping the last value', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const itemDir = path.join(repoDir, 'data', 'box');

        await fs.mkdir(itemDir, { recursive: true });
        await Promise.all([
            fs.writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8'),
            fs.writeFile(path.join(repoDir, 'tags.yml'), '[]\n', 'utf-8'),
            fs.writeFile(path.join(repoDir, 'collections.yml'), '[]\n', 'utf-8'),
        ]);
        await fs.writeFile(
            path.join(itemDir, 'box.yml'),
            [
                'name: Box',
                'description: Test item',
                'brand: First',
                'brand: Box',
                'updated_at: 2026-04-05 00:09',
                '',
            ].join('\n'),
            'utf-8',
        );

        const warnSpy = jest.spyOn((DataRepository as any).logger, 'warn').mockImplementation();
        const repository = await DataRepository.create(repoDir);

        await expect(repository.getItem('box')).resolves.toMatchObject({
            slug: 'box',
            name: 'Box',
            description: 'Test item',
            brand: 'Box',
            updated_at: '2026-04-05 00:09',
        });
        expect(warnSpy).toHaveBeenCalledTimes(1);

        await expect(repository.assertRuntimeCompatible()).rejects.toMatchObject({
            name: RuntimeYamlCompatibilityError.name,
            relativePath: 'data/box/box.yml',
        });

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    describe('a recreate', () => {
        let repoDir: string;
        const fileOf = (slug: string) => path.join(repoDir, 'data', slug, `${slug}.yml`);

        beforeEach(async () => {
            repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-recreate-'));
            for (const slug of ['atlas', 'globe']) {
                await fs.mkdir(path.dirname(fileOf(slug)), { recursive: true });
                await fs.writeFile(fileOf(slug), `name: ${slug}\n`);
            }
            await fs.writeFile(path.join(repoDir, 'tags.yml'), '[]\n');
        });

        afterEach(() => fs.rm(repoDir, { recursive: true, force: true }));

        it('clears the items and the lists', async () => {
            const repository = await DataRepository.create(repoDir);

            await repository.resetFiles();

            await expect(repository.getItems()).resolves.toEqual([]);
            await expect(fs.readdir(repoDir)).resolves.not.toContain('tags.yml');
        });

        it('leaves the items it is told to keep', async () => {
            const repository = await DataRepository.create(repoDir);

            await repository.resetFiles(['atlas']);

            await expect(repository.getItems()).resolves.toMatchObject([{ slug: 'atlas' }]);
            await expect(fs.readdir(repoDir)).resolves.not.toContain('tags.yml');
        });
    });

    describe('a checkout that holds no Work data', () => {
        let repoDir: string;

        beforeEach(async () => {
            repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-nothing-'));
            await fs.mkdir(path.join(repoDir, '.git'));
        });

        afterEach(async () => {
            await fs.rm(repoDir, { recursive: true, force: true });
        });

        it('holds no Work data with only the git folder', async () => {
            const repository = await DataRepository.create(repoDir);

            await expect(repository.holdsNoWorkData()).resolves.toBe(true);
        });

        it.each([
            ['a README', ['README.md']],
            ['a README and a licence', ['README.md', 'LICENSE']],
        ])('holds no Work data with only %s', async (_files, names) => {
            for (const name of names) {
                await fs.writeFile(path.join(repoDir, name), 'Atlas\n', 'utf-8');
            }
            const repository = await DataRepository.create(repoDir);

            await expect(repository.holdsNoWorkData()).resolves.toBe(true);
        });

        it('holds Work data with its settings file', async () => {
            await fs.mkdir(path.join(repoDir, '.works'));
            await fs.writeFile(
                path.join(repoDir, '.works', 'works.yml'),
                'company_name: Atlas\n',
                'utf-8',
            );
            await fs.writeFile(path.join(repoDir, 'README.md'), 'Atlas\n', 'utf-8');
            const repository = await DataRepository.create(repoDir);

            await expect(repository.holdsNoWorkData()).resolves.toBe(false);
        });

        it.each(['categories.yml', 'tags.yml', 'collections.yml'])(
            'holds Work data with an empty list in %s',
            async (name) => {
                await fs.writeFile(path.join(repoDir, name), '[]\n', 'utf-8');
                const repository = await DataRepository.create(repoDir);

                await expect(repository.holdsNoWorkData()).resolves.toBe(false);
            },
        );

        it('holds no Work data once the checkout is gone', async () => {
            const repository = await DataRepository.create(repoDir);
            await fs.rm(repoDir, { recursive: true, force: true });

            await expect(repository.holdsNoWorkData()).resolves.toBe(true);
        });
    });

    describe("an item's article", () => {
        let repoDir: string;

        beforeEach(async () => {
            repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-article-'));
            await fs.mkdir(path.join(repoDir, 'data', 'atlas'), { recursive: true });
        });

        afterEach(async () => {
            await fs.rm(repoDir, { recursive: true, force: true });
        });

        const writeItemFiles = async (yml: string, article?: string) => {
            const itemDir = path.join(repoDir, 'data', 'atlas');
            await fs.writeFile(path.join(itemDir, 'atlas.yml'), yml, 'utf-8');
            if (article !== undefined) {
                await fs.writeFile(path.join(itemDir, 'atlas.md'), article, 'utf-8');
            }
        };

        it('reads the article from its own file when the yml holds none', async () => {
            await writeItemFiles('name: Atlas\n', '# Atlas\n\nEvery country.\n');

            const repository = await DataRepository.create(repoDir);

            await expect(repository.getItem('atlas')).resolves.toMatchObject({
                name: 'Atlas',
                markdown: '# Atlas\n\nEvery country.\n',
            });
            await expect(repository.getItems()).resolves.toEqual([
                expect.objectContaining({ markdown: '# Atlas\n\nEvery country.\n' }),
            ]);
        });

        it('keeps the article the yml holds', async () => {
            await writeItemFiles('name: Atlas\nmarkdown: From the yml\n', 'From the file\n');

            const repository = await DataRepository.create(repoDir);

            await expect(repository.getItem('atlas')).resolves.toMatchObject({
                markdown: 'From the yml',
            });
        });

        it.each([
            [
                'the generator',
                '[https://atlas.example.com/maps\\[1\\]](https://atlas.example.com/maps[1])',
            ],
            [
                'a submission or a community item',
                '[https://atlas.example.com](https://atlas.example.com)',
            ],
        ])(
            'reads an item whose article file holds only the default lines of %s without an article',
            async (_writer, link) => {
                await writeItemFiles(
                    'name: Atlas\ndescription: Every country, now with rivers\n',
                    `# Atlas\n\nEvery country\n\n${link}`,
                );

                const repository = await DataRepository.create(repoDir);
                const item = await repository.getItem('atlas');

                expect(item).toEqual({
                    name: 'Atlas',
                    slug: 'atlas',
                    description: 'Every country, now with rivers',
                });
            },
        );

        it('reads the default lines of an item whose description holds an empty line without an article', async () => {
            await writeItemFiles(
                'name: Atlas\ndescription: |-\n  Every country.\n\n  Every river.\n',
                '# Atlas\n\nEvery country.\n\nEvery river.\n\n[https://atlas.example.com](https://atlas.example.com)',
            );

            const repository = await DataRepository.create(repoDir);
            const item = await repository.getItem('atlas');

            expect(item?.markdown).toBeUndefined();
        });

        it.each([
            [
                'a link',
                'name: Atlas\ndescription: Every country\n',
                '# Atlas\n\nEvery country\n\n[]()',
            ],
            ['a description', 'name: Atlas\n', '# Atlas\n\nundefined\n\n[undefined](undefined)'],
        ])(
            'reads the default lines of an item without %s without an article',
            async (_missing, yml, lines) => {
                await writeItemFiles(yml, lines);

                const repository = await DataRepository.create(repoDir);
                const item = await repository.getItem('atlas');

                expect(item?.markdown).toBeUndefined();
            },
        );

        it('reads the default lines of an item whose name changed only its capitals without an article', async () => {
            await writeItemFiles(
                'name: ATLAS\ndescription: Every country\n',
                '# Atlas\n\nEvery country\n\n[https://atlas.example.com](https://atlas.example.com)',
            );

            const repository = await DataRepository.create(repoDir);
            const item = await repository.getItem('atlas');

            expect(item?.markdown).toBeUndefined();
        });

        it('reads an item whose name is a number next to its default lines', async () => {
            await writeItemFiles('name: 1984\ndescription: A novel\n', '# 1984\n\nA novel\n\n[]()');

            const repository = await DataRepository.create(repoDir);

            await expect(repository.getItems()).resolves.toEqual([
                { name: 1984, slug: 'atlas', description: 'A novel' },
            ]);
        });

        it('reads an article with a long last line quickly', async () => {
            const article = `# Atlas\n\nEvery country\n\n[${'a]('.repeat(50_000)}`;
            await writeItemFiles('name: Atlas\ndescription: Every country\n', article);

            const repository = await DataRepository.create(repoDir);
            const started = Date.now();
            const item = await repository.getItem('atlas');

            expect(Date.now() - started).toBeLessThan(5000);
            expect(item?.markdown).toBe(article);
        });

        it('still reads a real article an earlier import left in the article file', async () => {
            const article =
                '# Atlas\n\nEvery country.\n\n## Rivers\n\nThe long ones.\n\n[Maps](https://atlas.example.com)';
            await writeItemFiles('name: Atlas\n', article);

            const repository = await DataRepository.create(repoDir);

            await expect(repository.getItem('atlas')).resolves.toMatchObject({ markdown: article });
        });

        it('reads an item without an article file as before', async () => {
            await writeItemFiles('name: Atlas\n');

            const repository = await DataRepository.create(repoDir);
            const item = await repository.getItem('atlas');

            expect(item).toEqual({ name: 'Atlas', slug: 'atlas' });
        });
    });

    it('counts item works without parsing malformed item YAML', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const itemDir = path.join(repoDir, 'data', 'broken-item');

        await fs.mkdir(itemDir, { recursive: true });
        await Promise.all([
            fs.writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8'),
            fs.writeFile(path.join(repoDir, 'tags.yml'), '[]\n', 'utf-8'),
            fs.writeFile(path.join(repoDir, 'collections.yml'), '[]\n', 'utf-8'),
        ]);
        await fs.writeFile(
            path.join(itemDir, 'broken-item.yml'),
            [
                'name: Broken Item',
                'updated_at: 2026-04-04 21:39',
                'ariant | Total Params | Active Params | Min VRAM (quantized) | Target Hardware |',
                '',
            ].join('\n'),
            'utf-8',
        );

        const repository = await DataRepository.create(repoDir);

        await expect(repository.countItems()).resolves.toBe(1);
        await expect(repository.getItem('broken-item')).rejects.toThrow();
        await expect(repository.assertRuntimeCompatible()).rejects.toMatchObject({
            name: RuntimeYamlCompatibilityError.name,
            relativePath: 'data/broken-item/broken-item.yml',
        });

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('certifies item YAML only when the strict runtime parser accepts the corpus', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));

        await fs.mkdir(path.join(repoDir, 'data', 'valid-item'), { recursive: true });
        await fs.writeFile(
            path.join(repoDir, 'data', 'valid-item', 'valid-item.yml'),
            ['name: Valid Item', 'description: Runtime-compatible YAML', ''].join('\n'),
            'utf-8',
        );

        const repository = await DataRepository.create(repoDir);

        await expect(repository.assertRuntimeCompatible()).resolves.toBeUndefined();

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('names the folder of an item from the root of the repository, as git does', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        await fs.mkdir(path.join(repoDir, 'data'), { recursive: true });

        const repository = await DataRepository.create(repoDir);

        expect(repository.getItemFolder('atlas')).toBe('data/atlas');
        expect(() => repository.getItemFolder('../outside')).toThrow();

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('names the folder of a comparison from the root of the repository, as git does', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));

        const repository = await DataRepository.create(repoDir);

        expect(repository.getComparisonFolder('atlas--globe')).toBe('comparisons/atlas--globe');
        expect(() => repository.getComparisonFolder('../outside')).toThrow();

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('names the files of the lists and of the README template, as git does', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        await fs.mkdir(path.join(repoDir, 'tags'), { recursive: true });

        const repository = await DataRepository.create(repoDir);

        expect(repository.getListFile('categories')).toBe('categories.yml');
        expect(repository.getListFile('tags')).toBe('tags/tags.yml');
        expect(repository.getListFile('collections')).toBe('collections.yml');
        expect(repository.getMarkdownTemplateFiles()).toEqual([
            'markdown/header.md',
            'markdown/footer.md',
        ]);

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('names the file of the references as git does, in their folder when the repository has one', async () => {
        const flat = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const foldered = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        await fs.mkdir(path.join(foldered, 'references'), { recursive: true });

        const withoutFolder = await DataRepository.create(flat);
        const withFolder = await DataRepository.create(foldered);

        expect(withoutFolder.getListFile('references')).toBe('references.yml');
        expect(withFolder.getListFile('references')).toBe('references/references.yml');

        await fs.rm(flat, { recursive: true, force: true });
        await fs.rm(foldered, { recursive: true, force: true });
    });

    it('tells when reading the settings wrote the default ones, and names their file', async () => {
        const bare = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const settled = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        await fs.mkdir(path.join(settled, '.works'), { recursive: true });
        await fs.writeFile(path.join(settled, '.works', 'works.yml'), 'autoapproval: true\n');

        const withoutSettings = await DataRepository.create(bare);
        const withSettings = await DataRepository.create(settled);
        await withoutSettings.getConfig();
        await withSettings.getConfig();

        expect(withoutSettings.wroteDefaultConfig).toBe(true);
        expect(withSettings.wroteDefaultConfig).toBe(false);
        expect(withoutSettings.getConfigFile()).toBe('.works/works.yml');
        await expect(withoutSettings.hasConfigFile()).resolves.toBe(true);
        await fs.rm(path.join(bare, '.works', 'works.yml'));
        await expect(withoutSettings.hasConfigFile()).resolves.toBe(false);

        await fs.rm(bare, { recursive: true, force: true });
        await fs.rm(settled, { recursive: true, force: true });
    });

    it('treats missing categories.yml and tags.yml as empty taxonomy lists', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        await fs.mkdir(path.join(repoDir, 'data'), { recursive: true });

        const repository = await DataRepository.create(repoDir);

        await expect(repository.getCategories()).resolves.toEqual([]);
        await expect(repository.getTags()).resolves.toEqual([]);

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('uses .works/works.yml as the primary data config', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));

        await fs.mkdir(path.join(repoDir, 'data'), { recursive: true });
        await fs.mkdir(path.join(repoDir, '.works'), { recursive: true });
        await Promise.all([
            fs.writeFile(
                path.join(repoDir, '.works/works.yml'),
                'name: Compare Cloud Pricing\n',
                'utf-8',
            ),
            fs.writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8'),
            fs.writeFile(path.join(repoDir, 'tags.yml'), '[]\n', 'utf-8'),
            fs.writeFile(path.join(repoDir, 'collections.yml'), '[]\n', 'utf-8'),
        ]);

        const repository = await DataRepository.create(repoDir);

        await expect(repository.getConfig()).resolves.toMatchObject({
            name: 'Compare Cloud Pricing',
        });

        await repository.writeConfig({
            name: 'Generated Config',
            version: 1,
        } as any);

        await expect(
            fs.readFile(path.join(repoDir, '.works/works.yml'), 'utf-8'),
        ).resolves.toContain('name: Generated Config');

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('uses provided default config overrides when creating .works/works.yml', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));

        const repository = await DataRepository.create(repoDir, {
            company_name: 'Compare Cloud Pricing',
        });

        await expect(repository.getConfig()).resolves.toMatchObject({
            company_name: 'Compare Cloud Pricing',
        });
        await expect(
            fs.readFile(path.join(repoDir, '.works/works.yml'), 'utf-8'),
        ).resolves.toContain('company_name: Compare Cloud Pricing');

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('reads and writes processed references', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const repository = await DataRepository.create(repoDir);

        await repository.writeReferences([
            {
                url: 'https://example.com/list?utm_source=test',
                normalized_url: 'https://example.com/list',
                first_seen_at: '2026-05-02T13:36:33.000Z',
                last_attempted_at: '2026-05-02T13:36:33.000Z',
                status: 'success',
                items_created: 4,
                pipeline: 'agent-pipeline',
            },
        ]);

        await expect(repository.getReferences()).resolves.toEqual([
            expect.objectContaining({
                url: 'https://example.com/list?utm_source=test',
                normalized_url: 'https://example.com/list',
                status: 'success',
                items_created: 4,
            }),
        ]);

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('confines item slugs to dataDir: rejects traversal slugs, preserves legit paths', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        await fs.mkdir(path.join(repoDir, 'data'), { recursive: true });

        const repository = await DataRepository.create(repoDir);
        const dataDir = path.join(repoDir, 'data');

        // (a) Malicious slugs that would escape dataDir must throw before any
        // fs sink (rm/mkdir/access) is reached — fail closed, never fail open.
        for (const hostile of ['../victim', '../../etc', '..', '.', 'a/b', 'a\\b', 'foo/../bar']) {
            await expect(repository.itemExists(hostile)).rejects.toThrow(/Invalid slug/);
            await expect(repository.removeItem(hostile)).rejects.toThrow(/Invalid slug/);
            await expect(repository.createItemDir({ slug: hostile } as any)).rejects.toThrow(
                /Invalid slug/,
            );
        }

        // Sanity: the guard actually prevented escape — no directory was
        // created outside dataDir for any hostile slug.
        await expect(fs.readdir(dataDir)).resolves.toEqual([]);

        // (b) A legitimate slugifyText-shaped slug still passes unchanged: the
        // item directory lands exactly at path.join(dataDir, slug) (the
        // pre-guard return value) and round-trips through the public API.
        const legitSlug = 'compare_cloud-pricing1';
        const expectedDir = path.join(dataDir, legitSlug);

        await expect(repository.itemExists(legitSlug)).resolves.toBe(false);
        await repository.createItemDir({ slug: legitSlug } as any);
        await expect(fs.stat(expectedDir)).resolves.toBeDefined();
        await expect(repository.itemExists(legitSlug)).resolves.toBe(true);
        await expect(fs.readdir(dataDir)).resolves.toEqual([legitSlug]);

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    // The comparison read sinks take the slug of a `GET …/comparisons/:slug`
    // request: a hostile slug is refused before any file is opened, and a
    // plain one still reads `<comparisons>/<slug>/<slug>{.yml,.md,-extended.md}`.
    it('confines comparison reads to the comparison directory', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const repository = await DataRepository.create(repoDir);

        // A read that reached the disk would answer ENOENT as null/undefined;
        // only the confinement check rejects.
        for (const hostile of ['../victim', '..', '.', 'a/b', 'a\\b', '/etc/passwd', 'x\0y']) {
            await expect(repository.getComparison(hostile)).rejects.toThrow(/Invalid slug/);
            await expect(repository.getComparisonMarkdown(hostile)).rejects.toThrow(/Invalid slug/);
            await expect(repository.getComparisonExtendedMarkdown(hostile)).rejects.toThrow(
                /Invalid slug/,
            );
        }

        const slug = 'netlify--vercel';
        await repository.writeComparison({ slug, sources: [] } as any);
        await repository.writeComparisonMarkdown(slug, '# Netlify vs Vercel');
        await repository.writeComparisonExtendedMarkdown(slug, '## More');

        await expect(repository.getComparison(slug)).resolves.toMatchObject({ slug });
        await expect(repository.getComparisonMarkdown(slug)).resolves.toBe('# Netlify vs Vercel');
        await expect(repository.getComparisonExtendedMarkdown(slug)).resolves.toBe('## More');
        await expect(repository.getComparisonMarkdown('absent')).resolves.toBeUndefined();
        await expect(
            fs.readdir(path.join(repoDir, 'comparisons', slug)).then((names) => names.sort()),
        ).resolves.toEqual([`${slug}-extended.md`, `${slug}.md`, `${slug}.yml`]);

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    // The data repository is the member's own GitHub repository. isomorphic-git
    // checks a mode-120000 entry out as a real symlink (fs.symlink), so a
    // committed link can point anywhere on the server. The slug checks above are
    // lexical and cannot see that; every read and write must refuse to follow a
    // link whose real target lies outside the checkout.
    describe('links that leave the cloned repository', () => {
        const SECRET = 'SERVER-SECRET=hunter2\n';
        let root: string;
        let repoDir: string;
        let outsideDir: string;

        // A directory link is a junction on Windows (no privilege needed) and
        // a plain symlink elsewhere (the type argument is ignored there).
        const linkDir = (target: string, link: string) => fs.symlink(target, link, 'junction');
        const linkFile = (target: string, link: string) => fs.symlink(target, link, 'file');

        beforeEach(async () => {
            root = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-links-'));
            repoDir = path.join(root, 'repo');
            outsideDir = path.join(root, 'outside');
            await fs.mkdir(repoDir, { recursive: true });
            await fs.mkdir(outsideDir, { recursive: true });
            await fs.writeFile(path.join(outsideDir, 'secret.md'), SECRET, 'utf-8');
            await fs.writeFile(path.join(outsideDir, 'x.yml'), 'slug: x\nsources: []\n', 'utf-8');
            await fs.writeFile(path.join(outsideDir, 'x.md'), SECRET, 'utf-8');
            await fs.writeFile(path.join(outsideDir, 'x-extended.md'), SECRET, 'utf-8');
        });

        afterEach(async () => {
            await fs.rm(root, { recursive: true, force: true });
        });

        it('reads a file that appears while its path is looked up', async () => {
            const realFs = jest.requireActual('node:fs/promises');
            const { realpath } = realFs;
            const file = path.join(repoDir, 'data', 'x', 'x.yml');
            const repository = await DataRepository.create(repoDir);
            let isFirstLook = true;
            const spy = jest.spyOn(realFs, 'realpath').mockImplementation(async (target) => {
                if (isFirstLook && target === file) {
                    isFirstLook = false;
                    await fs.mkdir(path.dirname(file), { recursive: true });
                    await fs.writeFile(file, 'name: X\n', 'utf-8');
                    throw Object.assign(new Error('not there yet'), { code: 'ENOENT' });
                }
                return realpath(target);
            });

            try {
                await expect(repository.getItem('x')).resolves.toMatchObject({ name: 'X' });
                expect(isFirstLook).toBe(false);
            } finally {
                spy.mockRestore();
            }
        });

        it('refuses a comparison file that links out of the repository', async () => {
            const compDir = path.join(repoDir, 'comparisons', 'x');
            await fs.mkdir(compDir, { recursive: true });
            await fs.writeFile(path.join(compDir, 'x.yml'), 'slug: x\nsources: []\n', 'utf-8');
            await linkFile(path.join(outsideDir, 'secret.md'), path.join(compDir, 'x.md'));
            await linkFile(path.join(outsideDir, 'secret.md'), path.join(compDir, 'x-extended.md'));

            const repository = await DataRepository.create(repoDir);

            await expect(repository.getComparison('x')).resolves.toMatchObject({ slug: 'x' });
            await expect(repository.getComparisonMarkdown('x')).rejects.toThrow(
                /link out of the data repository/,
            );
            await expect(repository.getComparisonExtendedMarkdown('x')).rejects.toThrow(
                /link out of the data repository/,
            );
        });

        it('refuses a comparison directory that links out of the repository', async () => {
            await fs.mkdir(path.join(repoDir, 'comparisons'), { recursive: true });
            await linkDir(outsideDir, path.join(repoDir, 'comparisons', 'x'));

            const repository = await DataRepository.create(repoDir);

            for (const read of [
                () => repository.getComparison('x'),
                () => repository.getComparisonMarkdown('x'),
                () => repository.getComparisonExtendedMarkdown('x'),
            ]) {
                const outcome = await read().then(
                    (value) => ({ value }),
                    (error: Error) => ({ error: error.message }),
                );
                expect(JSON.stringify(outcome)).not.toContain('hunter2');
                expect(outcome).toEqual({
                    error: expect.stringMatching(/link out of the data repository/),
                });
            }
        });

        it('refuses item, taxonomy and licence files that link out of the repository', async () => {
            const itemDir = path.join(repoDir, 'data', 'box');
            await fs.mkdir(itemDir, { recursive: true });
            await linkFile(path.join(outsideDir, 'x.yml'), path.join(itemDir, 'box.yml'));
            await linkFile(path.join(outsideDir, 'secret.md'), path.join(itemDir, 'box.md'));
            await linkFile(path.join(outsideDir, 'x.yml'), path.join(repoDir, 'categories.yml'));
            await linkFile(path.join(outsideDir, 'secret.md'), path.join(repoDir, 'LICENSE.md'));

            const repository = await DataRepository.create(repoDir);

            await expect(repository.getItem('box')).rejects.toThrow(
                /link out of the data repository/,
            );
            await expect(repository.getMarkdown('box')).rejects.toThrow(
                /link out of the data repository/,
            );
            await expect(repository.getCategories()).rejects.toThrow(
                /link out of the data repository/,
            );
            await expect(repository.getLicense()).rejects.toThrow(
                /link out of the data repository/,
            );
        });

        it('reads an item without its article when the article file links out of the repository', async () => {
            const itemDir = path.join(repoDir, 'data', 'box');
            await fs.mkdir(itemDir, { recursive: true });
            await fs.writeFile(path.join(itemDir, 'box.yml'), 'name: Box\n', 'utf-8');
            await linkFile(path.join(outsideDir, 'secret.md'), path.join(itemDir, 'box.md'));
            jest.spyOn((DataRepository as any).logger, 'warn').mockImplementation();

            const repository = await DataRepository.create(repoDir);
            const item = await repository.getItem('box');

            expect(item).toEqual({ name: 'Box', slug: 'box' });
            expect(JSON.stringify(item)).not.toContain('hunter2');
        });

        it('refuses to write through a link out of the repository', async () => {
            // An existing directory link: the write would land in outsideDir.
            await fs.mkdir(path.join(repoDir, 'data'), { recursive: true });
            await linkDir(outsideDir, path.join(repoDir, 'data', 'box'));
            // A dangling file link: writing it would create the target.
            const compDir = path.join(repoDir, 'comparisons', 'z');
            await fs.mkdir(compDir, { recursive: true });
            await linkFile(path.join(outsideDir, 'created.md'), path.join(compDir, 'z.md'));
            // A linked config directory.
            await linkDir(outsideDir, path.join(repoDir, '.works'));

            const repository = await DataRepository.create(repoDir);
            const before = (await fs.readdir(outsideDir)).sort();

            await expect(
                repository.writeItemMarkdown({ slug: 'box' } as any, 'pwned'),
            ).rejects.toThrow(/link out of the data repository/);
            await expect(repository.writeItem({ slug: 'box', name: 'Box' } as any)).rejects.toThrow(
                /link out of the data repository/,
            );
            await expect(repository.writeComparisonMarkdown('z', 'pwned')).rejects.toThrow(
                /link out of the data repository/,
            );
            await expect(repository.writeConfig({ company_name: 'pwned' })).rejects.toThrow(
                /link out of the data repository/,
            );

            await expect(fs.readdir(outsideDir).then((names) => names.sort())).resolves.toEqual(
                before,
            );
            await expect(fs.readFile(path.join(outsideDir, 'secret.md'), 'utf-8')).resolves.toBe(
                SECRET,
            );
        });

        it('still follows links that stay inside the repository, and a linked repository root', async () => {
            const sharedDir = path.join(repoDir, 'shared');
            const compDir = path.join(repoDir, 'comparisons', 'x');
            await fs.mkdir(sharedDir, { recursive: true });
            await fs.mkdir(compDir, { recursive: true });
            await fs.writeFile(path.join(sharedDir, 'x.md'), '# Shared', 'utf-8');
            await fs.writeFile(path.join(compDir, 'x.yml'), 'slug: x\nsources: []\n', 'utf-8');
            await linkFile(path.join(sharedDir, 'x.md'), path.join(compDir, 'x.md'));

            // The checkout itself reached through a link (a temp-dir alias).
            const alias = path.join(root, 'alias');
            await linkDir(repoDir, alias);
            const repository = await DataRepository.create(alias);

            await expect(repository.getComparison('x')).resolves.toMatchObject({ slug: 'x' });
            await expect(repository.getComparisonMarkdown('x')).resolves.toBe('# Shared');

            await repository.writeComparisonMarkdown('y', '# Y');
            await expect(repository.getComparisonMarkdown('y')).resolves.toBe('# Y');
            await repository.createItemDir({ slug: 'box' } as any);
            await repository.writeItem({ slug: 'box', name: 'Box' } as any);
            await expect(repository.getItem('box')).resolves.toMatchObject({ name: 'Box' });
            await expect(repository.ensureDefaultConfig()).resolves.toMatchObject({
                company_name: 'Acme',
            });
            await expect(
                fs.readFile(path.join(repoDir, 'comparisons', 'y', 'y.md'), 'utf-8'),
            ).resolves.toBe('# Y');
        });
    });

    it('normalizes public reference errors before writing references.yaml', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const repository = await DataRepository.create(repoDir);

        await repository.writeReferences([
            {
                url: 'https://example.com/empty',
                normalized_url: 'https://example.com/empty',
                last_attempted_at: '2026-05-02T13:36:33.000Z',
                status: 'empty',
                error: 'No items extracted',
            },
            {
                url: 'https://example.com/error',
                normalized_url: 'https://example.com/error',
                last_attempted_at: '2026-05-02T13:36:33.000Z',
                status: 'error',
                error: 'Content extraction failed for URL: https://example.com/error',
            },
        ]);

        const referencesYaml = await fs.readFile(path.join(repoDir, 'references.yml'), 'utf-8');
        expect(referencesYaml).toContain('No items retrieved from URL: https://example.com/empty');
        expect(referencesYaml).toContain('Processing failed for URL: https://example.com/error');
        expect(referencesYaml).not.toContain('No items extracted');
        expect(referencesYaml).not.toContain('Content extraction failed');

        await fs.rm(repoDir, { recursive: true, force: true });
    });

    it('rewrites the "tried" and "(plugin:" forms, and stays linear on a long whitespace run', async () => {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-repository-spec-'));
        const repository = await DataRepository.create(repoDir);
        const reference = (url: string, error: string) => ({
            url,
            normalized_url: url,
            last_attempted_at: '2026-05-02T13:36:33.000Z',
            status: 'error' as const,
            error,
        });

        const references = [
            reference(
                'https://a.test/',
                'Content extraction failed for https://a.test/; tried 2 plugins',
            ),
            reference(
                'https://b.test/',
                'Content extraction failed for https://b.test/   (plugin: local)',
            ),
            reference('https://c.test/', `Content extraction failed for x${' '.repeat(80_000)}y`),
        ];
        // The old lazy captures took seconds on 30k spaces; the fix is linear. CPU time
        // (`test/cpu-time.ts`): the rewrite runs on this thread, the file write does not.
        const ceilingMs = 1_500;
        const write = () => repository.writeReferences(references);
        expect(await cpuMsAsync(write, ceilingMs)).toBeLessThan(ceilingMs);

        const referencesYaml = await fs.readFile(path.join(repoDir, 'references.yml'), 'utf-8');
        expect(referencesYaml).toContain(
            'Content processing failed for https://a.test/; tried 2 plugins',
        );
        expect(referencesYaml).toContain(
            'Content processing failed for https://b.test/ (plugin: local)',
        );
        expect(referencesYaml).not.toContain('Content extraction failed');

        await fs.rm(repoDir, { recursive: true, force: true });
    });
});
