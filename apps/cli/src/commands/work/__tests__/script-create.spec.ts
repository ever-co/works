import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command } from 'commander';

const prompt = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
    getGitProviders: vi.fn(),
    checkGitProviderConnection: vi.fn(),
    getDeployProviders: vi.fn(),
    getGitProviderOrganizations: vi.fn(),
    createWork: vi.fn(),
    getWorks: vi.fn(),
    getWork: vi.fn(),
    getWorkConfig: vi.fn(),
    getGeneratorFormSchema: vi.fn(),
    generateContent: vi.fn(),
    submitItem: vi.fn(),
}));

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => ({ token: 'token' })),
    getCredentials: vi.fn(async () => ({ token: 'token' })),
}));
vi.mock('../../../services/api.service', () => ({
    getApiService: () => api,
    GenerationMethod: { CREATE_UPDATE: 'create-update', RECREATE: 'recreate' },
    WebsiteRepositoryCreationMethod: { CREATE_USING_TEMPLATE: 'create-using-template' },
}));
vi.mock('../../../utils/terminal', () => ({ canAsk: () => false }));

import { createCommand } from '../create';
import { generateCommand } from '../generate';
import { submitItemCommand } from '../submit-item';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

const work = {
    id: 'work-1',
    slug: 'recipes',
    name: 'Recipes',
    owner: 'anna',
    userRole: 'owner',
};

describe('setting up a Work in a script', () => {
    let written: string;
    let folder: string;

    /** The exit code and the object on standard output. */
    const run = async (command: Command, args: string[]) => {
        written = '';
        let code = 0;
        try {
            await command.parseAsync([...args, '--json'], { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            code = error.code;
        }
        return { code, output: JSON.parse(written) };
    };

    const save = (name: string, text: string) => {
        const path = join(folder, name);
        writeFileSync(path, text);
        return path;
    };

    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'works-cli-'));
        const github = { id: 'github', name: 'GitHub', enabled: true };
        api.getGitProviders.mockResolvedValue({ providers: [github] });
        api.checkGitProviderConnection.mockResolvedValue({ connected: true, username: 'anna' });
        api.getDeployProviders.mockResolvedValue({ providers: [] });
        api.getGitProviderOrganizations.mockResolvedValue({
            success: true,
            organizations: [{ login: 'Bakery' }],
        });
        api.getWorks.mockResolvedValue({ works: [work], total: 1 });
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            written += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Exit(Number(code));
        });
    });

    afterEach(() => {
        rmSync(folder, { recursive: true, force: true });
        expect(prompt).not.toHaveBeenCalled();
        vi.restoreAllMocks();
        vi.resetAllMocks();
    });

    describe('create', () => {
        const DESCRIPTION = 'Every recipe of the family in one place';

        it('names everything that is missing at once', async () => {
            const { code, output } = await run(createCommand, []);

            expect(code).toBe(2);
            const missing = output.error.details.problems.map(
                (problem: { option: string }) => problem.option,
            );
            expect(missing).toEqual(['--name', '--description']);
            expect(api.createWork).not.toHaveBeenCalled();
        });

        it('makes the short name from the name and prints the new id and address', async () => {
            api.createWork.mockResolvedValue({ work });
            const args = ['--name', 'Recipes', '--description', DESCRIPTION, '--owner', 'bakery'];

            const { code, output } = await run(createCommand, args);

            expect(code).toBe(0);
            expect(api.createWork).toHaveBeenCalledWith(
                expect.objectContaining({
                    slug: 'recipes',
                    owner: 'Bakery',
                    organization: true,
                    gitProvider: 'github',
                }),
            );
            expect(output.data.id).toBe('work-1');
            expect(output.data.address).toMatch(/\/works\/work-1$/);
        });

        it('says that the deploy providers could not be read when one is named', async () => {
            api.getDeployProviders.mockRejectedValue(new Error('The API is down'));
            const args = ['--name', 'Recipes', '--description', DESCRIPTION];

            const named = await run(createCommand, [...args, '--deploy-provider', 'vercel']);
            expect(named.code).toBe(1);
            expect(named.output.error.hint).toContain('The API is down');
            expect(api.createWork).not.toHaveBeenCalled();

            api.createWork.mockResolvedValue({ work });
            const unnamed = await run(createCommand, args);
            expect(unnamed.code).toBe(0);
        });

        it('stops at a taken short name and suggests a free one', async () => {
            api.createWork.mockRejectedValue({ response: { status: 409 }, message: 'Conflict' });

            const { code, output } = await run(createCommand, [
                '--name',
                'Recipes',
                '--description',
                DESCRIPTION,
            ]);

            expect(code).toBe(1);
            expect(output.error.details.suggested).toBe('recipes-1');
            expect(api.createWork).toHaveBeenCalledTimes(1);
        });
    });

    describe('generate', () => {
        const option = (id: string, configured = true) => ({
            id,
            name: id,
            configured,
            isDefault: id === 'tavily' || id === 'standard-pipeline',
        });

        beforeEach(() => {
            api.getWorkConfig.mockResolvedValue(null);
            api.getGeneratorFormSchema.mockResolvedValue({
                providers: {
                    pipeline: [option('standard-pipeline')],
                    search: [option('tavily'), option('brave'), option('exa', false)],
                    ai: [],
                    screenshot: [],
                    contentExtractor: [],
                },
                pluginFields: [
                    { name: 'max_items', type: 'number', label: 'Items', validation: { max: 50 } },
                    { name: 'keywords', type: 'tags', label: 'Keywords' },
                    {
                        name: 'language',
                        type: 'text',
                        label: 'Language',
                        validation: { required: true },
                    },
                ],
                defaultValues: { max_items: 10 },
            });
            api.generateContent.mockResolvedValue({ status: 'success', message: 'Started' });
        });

        it('names the missing prompt and the missing field of the form', async () => {
            const { code, output } = await run(generateCommand, ['recipes', '--yes']);

            expect(code).toBe(2);
            expect(output.error.details.problems).toEqual([
                expect.objectContaining({ option: '--prompt' }),
                expect.objectContaining({ option: '--field language=<value>' }),
            ]);
        });

        it('checks a field like the question about it', async () => {
            const args = ['recipes', '--yes', '--field', 'max_items=90', '--field', 'colour=red'];

            const { code, output } = await run(generateCommand, args);

            expect(code).toBe(2);
            expect(output.error.hint).toContain('Value must be at most 50');
            expect(output.error.hint).toContain('has no field "colour"');
        });

        it('sends what was given and ends with 1 when the generation failed', async () => {
            const generateStatus = { status: 'error', error: 'No answer from the model.' };
            api.getWork.mockResolvedValue({ work: { ...work, generateStatus } });
            const promptFile = save('prompt.txt', 'Italian recipes with photos\n');
            const args = ['recipes', '--yes', '--wait', '--prompt-file', promptFile];
            args.push('--provider', 'search=brave', '--field', 'keywords=pasta, pizza');
            args.push('--field', 'language=en');

            const { code, output } = await run(generateCommand, args);

            expect(api.generateContent).toHaveBeenCalledWith('work-1', {
                name: 'Recipes',
                prompt: 'Italian recipes with photos',
                generation_method: 'create-update',
                update_with_pull_request: false,
                website_repository_creation_method: 'create-using-template',
                providers: { pipeline: 'standard-pipeline', search: 'brave' },
                pluginConfig: { max_items: 10, keywords: ['pasta', 'pizza'], language: 'en' },
            });
            expect(code).toBe(1);
            expect(output.error.hint).toBe('No answer from the model.');
        });

        it('refuses a plugin that is not configured', async () => {
            const { code, output } = await run(generateCommand, [
                'recipes',
                '--yes',
                '--provider',
                'search=exa',
            ]);

            expect(code).toBe(1);
            expect(output.error.hint).toContain('exa is not configured');
            expect(api.generateContent).not.toHaveBeenCalled();
        });
    });

    describe('submit-item', () => {
        const pasta = {
            name: 'Pasta',
            url: 'https://example.com/pasta',
            description: 'With tomatoes',
            category: 'Dinner',
            tags: ['easy'],
        };

        it('submits one item from its options', async () => {
            api.submitItem.mockResolvedValue({
                status: 'success',
                slug: 'pasta',
                item_name: 'Pasta',
            });
            const args = ['recipes', '--yes', '--name', 'Pasta', '--url', pasta.url];
            args.push('--description', pasta.description, '--category', 'Dinner', '--tags', 'easy');

            const { code, output } = await run(submitItemCommand, args);

            expect(code).toBe(0);
            expect(output.data).toMatchObject({ slug: 'recipes', item: 'pasta' });
            expect(api.submitItem).toHaveBeenCalledWith(
                'work-1',
                expect.objectContaining({ source_url: pasta.url, tags: ['easy'] }),
            );
        });

        it('sends nothing when one item of the file is wrong', async () => {
            const file = save('items.json', JSON.stringify([pasta, { ...pasta, url: 'no' }]));

            const { code, output } = await run(submitItemCommand, [
                'recipes',
                '--yes',
                '--file',
                file,
            ]);

            expect(code).toBe(2);
            expect(output.error.hint).toContain('Item 2 (Pasta)');
            expect(api.submitItem).not.toHaveBeenCalled();
        });

        it('goes on after a refused item and tells which one it was', async () => {
            const pizza = { ...pasta, name: 'Pizza' };
            const file = save('items.json', JSON.stringify([pasta, pizza]));
            api.submitItem.mockRejectedValueOnce(new Error('The address is not allowed'));
            api.submitItem.mockResolvedValueOnce({ status: 'success', slug: 'pizza' });

            const { code, output } = await run(submitItemCommand, [
                'recipes',
                '--yes',
                '--file',
                file,
            ]);

            expect(code).toBe(1);
            expect(output.error.details).toMatchObject({
                submitted: 1,
                failed: 1,
                items: [
                    { name: 'Pasta', status: 'error', message: 'The address is not allowed' },
                    { name: 'Pizza', status: 'success', item: 'pizza' },
                ],
            });
        });
    });
});
