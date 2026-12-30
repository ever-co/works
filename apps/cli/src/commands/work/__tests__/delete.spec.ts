import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prompt = vi.hoisted(() => vi.fn());
const deleteWork = vi.hoisted(() => vi.fn());
const promptWorkSelection = vi.hoisted(() => vi.fn());

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({ requireAuth: vi.fn(async () => undefined) }));
vi.mock('../../../utils/terminal', () => ({ canAsk: () => true }));
vi.mock('../../../services/api.service', () => ({ getApiService: () => ({ deleteWork }) }));
vi.mock('../work-prompt.service', () => ({
    canDelete: () => true,
    WorkPromptService: class {
        promptWorkSelection = promptWorkSelection;
        formatSelectedWork = () => 'AI Tools';
    },
}));

import { deleteCommand } from '../delete';

type Question = { name: string; message: string };

const DATA = 'Delete data repository?';
const MARKDOWN = 'Delete markdown repository?';
const WEBSITE = 'Delete website repository?';
const BOTH = 'Delete repository storage/ai-tools? It holds both the data and the markdown.';

const oneRepository = {
    data: { owner: 'storage', repo: 'ai-tools' },
    work: { owner: 'storage', repo: 'ai-tools' },
};

describe('work delete', () => {
    let asked: string[];
    let printed: string[];

    const run = async (options: {
        yes?: string[];
        relatedRepositories?: typeof oneRepository;
        repositoryNames?: Record<'data' | 'markdown' | 'website', string | null>;
        response?: Record<string, unknown>;
    }): Promise<void> => {
        promptWorkSelection.mockResolvedValue({
            cancelled: false,
            role: 'owner',
            isShared: false,
            work: {
                id: 'work-1',
                slug: 'ai-tools',
                owner: 'anna',
                sourceRepository: { relatedRepositories: options.relatedRepositories },
                repositoryNames: options.repositoryNames,
            },
        });
        deleteWork.mockResolvedValue({ status: 'success', slug: 'ai-tools', ...options.response });
        prompt.mockImplementation(async (questions: Question[]) => {
            const answers: Record<string, unknown> = {};
            for (const { name, message } of questions) {
                asked.push(message);
                answers[name] = options.yes?.includes(message) ?? false;
                if (name === 'reason') answers[name] = '';
                if (name === 'proceed') answers[name] = true;
            }
            return answers;
        });
        await deleteCommand.parseAsync([], { from: 'user' });
    };

    beforeEach(() => {
        asked = [];
        printed = [];
        deleteWork.mockReset();
        vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
            // eslint-disable-next-line no-control-regex
            printed.push(parts.join(' ').replace(/\u001b\[\d+m/g, ''));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('asks one question about the repository that holds the data and the README', async () => {
        await run({
            relatedRepositories: oneRepository,
            yes: [BOTH],
            response: { deleted_repositories: ['storage/ai-tools'] },
        });

        expect(asked.slice(0, 2)).toEqual([BOTH, WEBSITE]);
        expect(deleteWork).toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({
                delete_data_repository: true,
                delete_markdown_repository: false,
                delete_website_repository: false,
            }),
        );
        const text = printed.join('\n');
        const [, afterDelete] = text.split('Deleted repositories:');
        expect(afterDelete).toContain('• storage/ai-tools\n');
        const [, notDeleted] = text.split('Some repositories were not deleted.');
        expect(notDeleted).toContain('• anna/ai-tools-website');
        expect(notDeleted).not.toContain('storage/ai-tools');
    });

    it('keeps everything on "No" to that question', async () => {
        // A "Yes" to the markdown repository deleted the data as well.
        await run({ relatedRepositories: oneRepository, yes: [MARKDOWN] });

        expect(deleteWork).toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({
                delete_data_repository: false,
                delete_markdown_repository: false,
                delete_website_repository: false,
            }),
        );
        expect(printed.join('\n')).toContain('• storage/ai-tools');
    });

    it('asks about two repositories as before', async () => {
        await run({ yes: [MARKDOWN], response: { deleted_repositories: ['anna/ai-tools'] } });

        expect(asked.slice(0, 5)).toEqual([
            DATA,
            MARKDOWN,
            WEBSITE,
            'Force delete (skip safety checks)?',
            'Reason for deletion (optional):',
        ]);
        expect(deleteWork).toHaveBeenCalledWith('work-1', {
            reason: undefined,
            force_delete: false,
            delete_data_repository: false,
            delete_markdown_repository: true,
            delete_website_repository: false,
        });
        const [, notDeleted] = printed.join('\n').split('Some repositories were not deleted.');
        expect(notDeleted).toContain('• anna/ai-tools-data');
        expect(notDeleted).toContain('• anna/ai-tools-website');
    });

    it('names each repository of an imported Work in the account it is in', async () => {
        const website = 'Delete website repository marie/ai-tools-website?';
        await run({
            repositoryNames: {
                data: 'anna/ai-tools',
                markdown: 'marie/ai-tools',
                website: 'marie/ai-tools-website',
            },
            yes: [website],
            response: { deleted_repositories: ['marie/ai-tools-website'] },
        });

        expect(asked.slice(0, 3)).toEqual([
            'Delete data repository anna/ai-tools?',
            'Delete markdown repository marie/ai-tools?',
            website,
        ]);
        const text = printed.join('\n');
        expect(text).toContain('Delete website repository marie/ai-tools-website: Yes');
        const [, notDeleted] = text.split('Some repositories were not deleted.');
        expect(notDeleted).toContain('• anna/ai-tools\n');
        expect(notDeleted).toContain('• marie/ai-tools');
        expect(notDeleted).not.toContain('website');
    });

    it('asks nothing about a repository the Work does not have', async () => {
        await run({ repositoryNames: { data: 'marie/ai-tools', markdown: null, website: null } });

        expect(asked.slice(0, 2)).toEqual([
            'Delete data repository marie/ai-tools?',
            'Force delete (skip safety checks)?',
        ]);
        expect(deleteWork).toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({
                delete_markdown_repository: false,
                delete_website_repository: false,
            }),
        );
    });

    it('gives the reason for a repository the API kept', async () => {
        await run({
            yes: [DATA, MARKDOWN, WEBSITE],
            response: {
                deleted_repositories: ['anna/ai-tools', 'anna/ai-tools-website'],
                kept_repositories: [
                    { repository: 'anna/ai-tools-data', reason: 'used_by_another_work' },
                ],
            },
        });

        const text = printed.join('\n');
        expect(text).toContain('• anna/ai-tools-data: another Work uses it');
        expect(text).not.toContain('Some repositories were not deleted.');
    });
});
