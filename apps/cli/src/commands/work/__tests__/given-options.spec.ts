import inquirer from 'inquirer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
    getGitProviders: vi.fn(),
    checkGitProviderConnection: vi.fn(),
    getWorks: vi.fn(),
    getWorkConfig: vi.fn(),
    getGeneratorFormSchema: vi.fn(),
    generateContent: vi.fn(),
    submitItem: vi.fn(),
}));

vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({ requireAuth: vi.fn(async () => ({ token: 'token' })) }));
vi.mock('../../../services/api.service', () => ({
    getApiService: () => api,
    GenerationMethod: { CREATE_UPDATE: 'create-update', RECREATE: 'recreate' },
    WebsiteRepositoryCreationMethod: { CREATE_USING_TEMPLATE: 'create-using-template' },
}));
vi.mock('../../../utils/terminal', () => ({ canAsk: () => true }));

import { generateCommand } from '../generate';
import { GeneratePromptService } from '../generate-prompt.service';
import { submitItemCommand } from '../submit-item';

type Ask = (message: string) => Promise<unknown>;
const shared = GeneratePromptService.prototype as unknown as Record<
    'promptSelect' | 'promptConfirm' | 'promptOptionalText',
    Ask
>;

interface Question {
    name: string;
    message: string;
    when?: boolean;
}

describe('a Work command at a terminal with some options', () => {
    let asked: string[];

    /** Answers every question that is open, by its text. */
    const answerWith = (answers: Record<string, unknown>) => {
        const answer = async (questions: Question | Question[]) => {
            const open = [questions].flat().filter((question) => question.when !== false);
            asked.push(...open.map((question) => question.message));
            return Object.fromEntries(open.map(({ name, message }) => [name, answers[message]]));
        };
        vi.spyOn(inquirer, 'prompt').mockImplementation(answer as never);
        // The shared package has an inquirer of its own.
        for (const method of ['promptSelect', 'promptConfirm', 'promptOptionalText'] as const) {
            vi.spyOn(shared, method).mockImplementation(async (message) => {
                asked.push(message);
                return answers[message];
            });
        }
    };

    beforeEach(() => {
        asked = [];
        const work = { id: 'work-1', slug: 'recipes', name: 'Recipes', userRole: 'owner' };
        api.getWorks.mockResolvedValue({ works: [work], total: 1 });
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetAllMocks();
    });

    it('asks for the rest of an item only', async () => {
        api.submitItem.mockResolvedValue({ status: 'success', slug: 'pasta' });
        answerWith({
            'Item description:': 'With tomatoes',
            'Tags (comma-separated, optional):': '',
            'Mark as featured?': false,
            'Submit this item?': true,
        });
        const args = ['recipes', '--name', 'Pasta', '--url', 'https://example.com/pasta'];
        args.push('--category', 'Dinner', '--brand', 'Anna');

        await submitItemCommand.parseAsync(args, { from: 'user' });

        expect(asked).toEqual([
            'Item description:',
            'Tags (comma-separated, optional):',
            'Brand logo URL (optional):',
            'Image URLs (comma-separated, optional):',
            'Mark as featured?',
            'Submit this item?',
        ]);
        const [, sent] = api.submitItem.mock.calls[0];
        expect(sent).toMatchObject({ name: 'Pasta', description: 'With tomatoes', brand: 'Anna' });
        expect(sent.tags).toBeUndefined();
    });

    it('asks for the rest of a generation only', async () => {
        api.getGitProviders.mockResolvedValue({ providers: [{ id: 'github', enabled: true }] });
        api.checkGitProviderConnection.mockResolvedValue({ connected: true });
        api.getWorkConfig.mockResolvedValue({
            metadata: { initial_prompt: 'Recipes from Italy', last_request_data: undefined },
        });
        const option = (id: string) => ({ id, name: id, configured: true });
        api.getGeneratorFormSchema.mockResolvedValue({
            providers: {
                pipeline: [option('standard-pipeline'), option('agent-pipeline')],
                search: [option('tavily'), option('brave')],
                ai: [],
                screenshot: [],
                contentExtractor: [],
            },
            pluginFields: [
                { name: 'max_items', type: 'number', label: 'Items' },
                { name: 'language', type: 'text', label: 'Language' },
            ],
        });
        api.generateContent.mockResolvedValue({ status: 'success' });
        answerWith({
            'Search Provider:': 'brave',
            'Language:': 'en',
            'Update with pull request?': true,
            'Proceed with generation?': true,
        });
        const args = ['recipes', '--prompt', 'Recipes from Sicily', '--field', 'max_items=5'];
        args.push('--provider', 'pipeline=agent-pipeline', '--method', 'create-update');

        await generateCommand.parseAsync(args, { from: 'user' });

        expect(asked).toEqual([
            'Search Provider:',
            'Language:',
            'Update with pull request?',
            'Proceed with generation?',
        ]);
        expect(api.generateContent).toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({
                prompt: 'Recipes from Sicily',
                update_with_pull_request: true,
                providers: { pipeline: 'agent-pipeline', search: 'brave' },
                pluginConfig: { max_items: 5, language: 'en' },
            }),
        );
    });
});
