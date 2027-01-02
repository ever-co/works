import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Test, TestingModule } from '@nestjs/testing';
import * as yaml from 'yaml';
import type { ItemData } from '@ever-works/contracts';
import type { PipelineResult } from '@ever-works/plugin';
import { GitFacadeService } from '../../facades/git.facade';
import { Work } from '../../entities/work.entity';
import { User } from '../../entities/user.entity';
import { GenerationMethod } from '../../items-generator/dto';
import { PipelineOrchestratorService } from '../../pipeline';
import { WorkOperationsService } from '../../work-operations';
import { CategoryIconService } from '../../services/category-icon';
import { WorksConfigWriterService } from '../../works-config/services/works-config-writer.service';
import { slugifyText } from '../../utils/text.utils';
import { DataGeneratorService } from './data-generator.service';

/** A generation run never writes one item over another one of the Work or of the same run. */
describe('DataGeneratorService item slugs', () => {
    let repoDir: string;
    let service: DataGeneratorService;
    let pipelineItems: ItemData[];

    const owner = { id: 'owner-1' } as User;
    const user = { id: 'user-1' } as User;
    const work = {
        id: 'work-1',
        name: 'Languages',
        slug: 'languages',
        kind: 'directory',
        user: owner,
        gitProvider: 'github',
        organization: null,
        getDataRepo: () => 'languages-data',
        getMainRepo: () => 'languages',
        getRepoOwner: () => 'ever-works',
        resolveCommitter: () => ({ name: 'Test User', email: 'test@example.com' }),
    } as unknown as Work;

    const itemOf = (name: string, address: string, extra: Partial<ItemData> = {}): ItemData => ({
        name,
        description: `About ${name}`,
        slug: slugifyText(name),
        source_url: `https://example.com/${address}`,
        category: 'languages',
        tags: [],
        markdown: `${name}.`,
        ...extra,
    });

    const namesBySlug = async (): Promise<Record<string, string>> => {
        const slugs = await readdir(path.join(repoDir, 'data'));
        const entries = await Promise.all(
            slugs.map(async (slug) => [slug, (await readItem(slug)).name] as const),
        );
        return Object.fromEntries(entries);
    };
    const readItem = async (slug: string) =>
        yaml.parse(await readFile(path.join(repoDir, 'data', slug, `${slug}.yml`), 'utf-8'));

    const update = {
        name: 'Languages',
        prompt: 'Programming languages',
        generation_method: GenerationMethod.CREATE_UPDATE,
        pluginConfig: { generate_category_icons: false },
    } as any;

    beforeEach(async () => {
        repoDir = await mkdtemp(path.join(tmpdir(), 'item-slugs-'));
        await Promise.all([
            writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8'),
            writeFile(path.join(repoDir, 'tags.yml'), '[]\n', 'utf-8'),
            writeFile(path.join(repoDir, 'collections.yml'), '[]\n', 'utf-8'),
        ]);
        await mkdir(path.join(repoDir, 'data', 'c'), { recursive: true });
        await writeFile(
            path.join(repoDir, 'data', 'c', 'c.yml'),
            'name: C\ndescription: About C\nsource_url: https://example.com/c\nhealth: { status: healthy }\n',
            'utf-8',
        );
        pipelineItems = [];

        const gitFacade = {
            cloneOrPull: jest.fn().mockResolvedValue(repoDir),
            repositoryExists: jest.fn().mockResolvedValue(true),
            createRepository: jest.fn().mockResolvedValue({
                owner: 'ever-works',
                name: 'languages-data',
                fullName: 'ever-works/languages-data',
            }),
            getStatus: jest.fn().mockResolvedValue([]),
            getMainBranch: jest.fn().mockResolvedValue('main'),
            switchBranch: jest.fn().mockResolvedValue('main'),
            addAll: jest.fn(),
            commit: jest.fn().mockResolvedValue('sha'),
            push: jest.fn(),
            getWebUrl: jest.fn().mockResolvedValue('https://github.com/ever-works/languages'),
        };
        const pipelineOrchestrator = {
            execute: jest.fn().mockImplementation(async (): Promise<PipelineResult> => ({
                success: true,
                outputs: {
                    items: pipelineItems,
                    categories: [{ id: 'languages', name: 'Languages' }],
                    tags: [],
                    collections: [],
                    brands: [],
                },
                duration: 1,
                stepsCompleted: 1,
                totalSteps: 1,
            })),
            resumeOrExecute: jest.fn(),
        };

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                DataGeneratorService,
                { provide: GitFacadeService, useValue: gitFacade },
                { provide: PipelineOrchestratorService, useValue: pipelineOrchestrator },
                { provide: WorkOperationsService, useValue: { updateWork: jest.fn() } },
                {
                    provide: WorksConfigWriterService,
                    useValue: { writeToDataRepository: jest.fn() },
                },
                { provide: CategoryIconService, useValue: {} },
            ],
        }).compile();
        service = module.get(DataGeneratorService);
        jest.spyOn(service, 'refreshDataCache').mockResolvedValue(null);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await rm(repoDir, { recursive: true, force: true });
    });

    it('adds an item whose name leads to the slug of another one', async () => {
        pipelineItems = [itemOf('C#', 'c-sharp'), itemOf('C++', 'cpp')];

        const result = await service.initialize(work, user, update);

        expect(result).toMatchObject({
            success: true,
            stats: { newItemsCount: 2, updatedItemsCount: 0 },
        });
        expect(await namesBySlug()).toEqual({ c: 'C', 'c-2': 'C#', 'c-3': 'C++' });
        expect((await readItem('c-2')).health).toBeUndefined();
    });

    it('updates the same items when the run is repeated', async () => {
        pipelineItems = [itemOf('C#', 'c-sharp'), itemOf('メモ', 'memo'), itemOf('地図', 'map')];
        await service.initialize(work, user, update);
        const afterFirstRun = await namesBySlug();

        pipelineItems = [itemOf('地図', 'map'), itemOf('C', 'c'), itemOf('C#', 'c-sharp')];
        const result = await service.initialize(work, user, update);

        expect(result).toMatchObject({ stats: { newItemsCount: 0, updatedItemsCount: 3 } });
        expect(Object.values(afterFirstRun).sort()).toEqual(['C', 'C#', 'メモ', '地図'].sort());
        expect(await namesBySlug()).toEqual(afterFirstRun);
        expect((await readItem('c')).health).toEqual({ status: 'healthy' });
    });

    it('points a relation at the item with exactly that name', async () => {
        const relations = [
            { type: 'alternative_to', item: 'C#' },
            { type: 'built_on', name: 'C' },
        ];
        pipelineItems = [itemOf('C#', 'c-sharp'), itemOf('Kotlin', 'kotlin', { relations })];

        await service.initialize(work, user, update);

        expect((await readItem('kotlin')).relations).toEqual([
            { type: 'alternative_to', item: 'c-2' },
            { type: 'built_on', item: 'c', name: 'C' },
        ]);
    });

    it('keeps what a person set on an item when the run finds nothing for it', async () => {
        await writeFile(
            path.join(repoDir, 'data', 'c', 'c.yml'),
            yaml.stringify({
                name: 'C',
                description: 'About C',
                source_url: 'https://example.com/c',
                category: 'languages',
                collection: 'starter',
                featured: true,
                order: 3,
                images: ['https://example.com/c.png'],
            }),
            'utf-8',
        );
        pipelineItems = [
            itemOf('C', 'c', {
                description: 'A language from 1972',
                collection: undefined,
                featured: false,
                images: [],
            }),
        ];

        await service.initialize(work, user, update);

        expect(await readItem('c')).toMatchObject({
            description: 'A language from 1972',
            collection: 'starter',
            featured: true,
            order: 3,
            images: ['https://example.com/c.png'],
        });
    });

    it('leaves the fields alone that somebody changed by hand, under the same slug', async () => {
        const byHand = {
            name: 'The C language',
            description: 'Written by hand',
            source_url: 'https://example.com/c',
            edited_fields: ['name', 'description'],
        };
        await writeFile(path.join(repoDir, 'data', 'c', 'c.yml'), yaml.stringify(byHand), 'utf-8');
        pipelineItems = [itemOf('C', 'c', { tags: ['old'] })];

        await service.initialize(work, user, update);

        expect(await namesBySlug()).toEqual({ c: 'The C language' });
        expect(await readItem('c')).toMatchObject({ ...byHand, tags: ['old'] });
    });

    it('takes nothing over from an item that is created anew', async () => {
        await writeFile(
            path.join(repoDir, 'data', 'c', 'c.yml'),
            yaml.stringify({
                name: 'C',
                description: 'About C',
                source_url: 'https://example.com/c',
                collection: 'starter',
            }),
            'utf-8',
        );
        pipelineItems = [itemOf('C', 'c')];

        await service.initialize(work, user, {
            ...update,
            generation_method: GenerationMethod.RECREATE,
        });

        expect((await readItem('c')).collection).toBeUndefined();
    });
});
