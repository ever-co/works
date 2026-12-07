import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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
import { DataGeneratorService } from './data-generator.service';

/**
 * A generation run writes the relations a pipeline returns into each item's
 * YAML, checked against the Work's items, and keeps the relations an item's
 * YAML already has. An item without relations gets no `relations` key.
 */
describe('DataGeneratorService item relations', () => {
    let repoDir: string;
    let service: DataGeneratorService;
    let pipelineItems: ItemData[];

    const owner = { id: 'owner-1' } as User;
    const user = { id: 'user-1' } as User;
    const work = {
        id: 'work-1',
        name: 'Flowbase',
        slug: 'flowbase',
        kind: 'directory',
        user: owner,
        gitProvider: 'github',
        organization: null,
        getDataRepo: () => 'flowbase-data',
        getMainRepo: () => 'flowbase',
        getRepoOwner: () => 'ever-works',
        resolveCommitter: () => ({ name: 'Test User', email: 'test@example.com' }),
    } as unknown as Work;

    const itemOf = (name: string, slug: string, extra: Partial<ItemData> = {}): ItemData => ({
        name,
        description: `${name} moves work along.`,
        slug,
        source_url: `https://${slug}.example`,
        category: 'automation',
        tags: ['workflow'],
        markdown: `${name}.`,
        ...extra,
    });

    const writeExistingItem = async (slug: string, content: string) => {
        await mkdir(path.join(repoDir, 'data', slug), { recursive: true });
        await writeFile(path.join(repoDir, 'data', slug, `${slug}.yml`), content, 'utf-8');
    };
    const readItemYaml = (slug: string) =>
        readFile(path.join(repoDir, 'data', slug, `${slug}.yml`), 'utf-8');

    const update = {
        name: 'Flowbase',
        prompt: 'Workflow automation tools',
        generation_method: GenerationMethod.CREATE_UPDATE,
        pluginConfig: { generate_category_icons: false },
    } as any;

    beforeEach(async () => {
        repoDir = await mkdtemp(path.join(tmpdir(), 'item-relations-'));
        await Promise.all([
            writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8'),
            writeFile(path.join(repoDir, 'tags.yml'), '[]\n', 'utf-8'),
            writeFile(path.join(repoDir, 'collections.yml'), '[]\n', 'utf-8'),
        ]);
        await writeExistingItem(
            'flowpilot',
            [
                'name: Flowpilot',
                'description: Flowpilot moves work along.',
                'source_url: https://flowpilot.example',
                'relations:',
                '  - type: alternative_to',
                '    name: Gridnote',
                '    note: Written by hand',
                '',
            ].join('\n'),
        );
        await writeExistingItem(
            'taskloom',
            'name: Taskloom\ndescription: Taskloom moves work along.\nsource_url: https://taskloom.example\n',
        );
        pipelineItems = [];

        const gitFacade = {
            cloneOrPull: jest.fn().mockResolvedValue(repoDir),
            repositoryExists: jest.fn().mockResolvedValue(true),
            createRepository: jest.fn().mockResolvedValue({
                owner: 'ever-works',
                name: 'flowbase-data',
                fullName: 'ever-works/flowbase-data',
            }),
            getStatus: jest.fn().mockResolvedValue([]),
            getMainBranch: jest.fn().mockResolvedValue('main'),
            switchBranch: jest.fn().mockResolvedValue('main'),
            addAll: jest.fn(),
            commit: jest.fn().mockResolvedValue('sha'),
            push: jest.fn(),
            getWebUrl: jest.fn().mockResolvedValue('https://github.com/ever-works/flowbase'),
        };
        const pipelineOrchestrator = {
            execute: jest.fn().mockImplementation(async (): Promise<PipelineResult> => ({
                success: true,
                outputs: {
                    items: pipelineItems,
                    categories: [{ id: 'automation', name: 'Automation' }],
                    tags: [{ id: 'workflow', name: 'Workflow' }],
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

    it('writes the relations a pipeline returned, checked against the items of the Work', async () => {
        pipelineItems = [
            itemOf('Relaybox', 'relaybox', {
                relations: [
                    { type: 'Alternative To', item: 'flowpilot' },
                    { type: 'integrates-with', item: 'Taskloom' },
                    { type: 'alternative_to', item: 'relaybox' },
                    { type: 'built_on', name: 'Streamkit', url: 'javascript:alert(1)' },
                    { type: 'alternative_to', item: 'nowhere' },
                    { type: 'alternative_to', item: 'flowpilot' },
                ],
            }),
        ];

        const result = await service.initialize(work, user, update);

        expect(result).toMatchObject({ success: true });
        expect(yaml.parse(await readItemYaml('relaybox')).relations).toEqual([
            { type: 'alternative_to', item: 'flowpilot' },
            { type: 'integrates_with', item: 'taskloom' },
            { type: 'built_on', name: 'Streamkit' },
        ]);
    });

    it('resolves a relation to an item generated in the same run', async () => {
        pipelineItems = [
            itemOf('Relaybox', 'relaybox', {
                relations: [{ type: 'competitor_of', item: 'gridnote' }],
            }),
            itemOf('Gridnote', 'gridnote'),
        ];

        await service.initialize(work, user, update);

        expect(yaml.parse(await readItemYaml('relaybox')).relations).toEqual([
            { type: 'competitor_of', item: 'gridnote' },
        ]);
    });

    it('keeps the relations an updated item already has, as written, and adds the new ones', async () => {
        pipelineItems = [
            itemOf('Flowpilot', 'flowpilot', {
                relations: [
                    { type: 'alternative_to', name: 'gridnote' },
                    { type: 'integrates_with', item: 'taskloom' },
                ],
            }),
        ];

        await service.initialize(work, user, update);

        expect(yaml.parse(await readItemYaml('flowpilot')).relations).toEqual([
            { type: 'alternative_to', name: 'Gridnote', note: 'Written by hand' },
            { type: 'integrates_with', item: 'taskloom' },
        ]);
    });

    it('keeps the relations of an updated item the pipeline returned without any', async () => {
        pipelineItems = [itemOf('Flowpilot', 'flowpilot')];

        await service.initialize(work, user, update);

        const written = yaml.parse(await readItemYaml('flowpilot'));
        expect(written.description).toBe('Flowpilot moves work along.');
        expect(written.relations).toEqual([
            { type: 'alternative_to', name: 'Gridnote', note: 'Written by hand' },
        ]);
    });

    it('writes no relations key for an item without relations', async () => {
        pipelineItems = [
            itemOf('Taskloom', 'taskloom'),
            itemOf('Gridnote', 'gridnote', {
                relations: [{ type: 'alternative_to', item: 'gridnote' }],
            }),
        ];

        await service.initialize(work, user, update);

        expect(await readItemYaml('taskloom')).not.toContain('relations');
        expect(await readItemYaml('gridnote')).not.toContain('relations');
    });
});
