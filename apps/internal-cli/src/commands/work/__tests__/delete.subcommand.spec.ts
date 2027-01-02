import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prompt = vi.hoisted(() => vi.fn());

vi.mock('@ever-works/agent/database', () => ({
    UserRepository: class {},
    WorkMemberRepository: class {},
    WorkRepository: class {},
}));
vi.mock('@ever-works/agent/entities', () => ({ WorkMemberRole: {} }));
vi.mock('@ever-works/agent/services', () => ({ WorkLifecycleService: class {} }));
vi.mock('../work-prompt.service', () => ({ WorkPromptService: class {} }));
vi.mock('../config-check.service', () => ({ ConfigCheckService: class {} }));
vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn() };
        return spinner;
    },
}));

import { DeleteSubCommand } from '../delete.subcommand';

type Question = { name: string; message: string; default?: boolean };

const DATA = 'Delete data repository?';
const MARKDOWN = 'Delete markdown repository?';
const WEBSITE = 'Delete website repository?';
const BOTH = 'Delete repository storage/ai-tools? It holds both the data and the markdown.';

const workWith = (data: string, markdown: string) => ({
    id: 'work-1',
    slug: 'ai-tools',
    getRepoOwner: () => 'storage',
    getDataRepo: () => data,
    getMainRepo: () => markdown,
    getWebsiteRepo: () => 'ai-tools-website',
});
const oneRepository = workWith('ai-tools', 'AI-Tools');
const twoRepositories = workWith('ai-tools-data', 'ai-tools');

describe('work delete of the internal tool', () => {
    const deleteWork = vi.fn();
    let asked: Question[];
    let printed: string[];

    /** Answers each question with its default, except those in `no`. */
    const run = async (
        work: typeof oneRepository,
        no: string[] = [],
        response: Record<string, unknown> = {},
    ): Promise<void> => {
        deleteWork.mockResolvedValue({ status: 'success', slug: 'ai-tools', ...response });
        prompt.mockImplementation(async (questions: Question[]) => {
            const answers: Record<string, unknown> = {};
            for (const question of questions) {
                asked.push(question);
                answers[question.name] = question.default ?? '';
                if (no.includes(question.message)) answers[question.name] = false;
                if (question.name === 'proceed') answers[question.name] = true;
                if (question.name === 'confirmation') answers[question.name] = work.slug;
            }
            return answers;
        });
        const selection = { cancelled: false, work, role: 'owner', isShared: false };
        const command = new DeleteSubCommand(
            {} as never,
            { promptWorkSelection: async () => selection, formatSelectedWork: () => '' } as never,
            { requireConfiguration: async () => undefined } as never,
            { deleteWork } as never,
            { createOrGetLocalUser: async () => ({ id: 'user-1' }) } as never,
        );
        await command.run();
    };

    const messages = (): string[] => asked.map((question) => question.message);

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
        await run(oneRepository);

        expect(messages().slice(0, 2)).toEqual([BOTH, WEBSITE]);
        expect(deleteWork).toHaveBeenCalledWith(
            'work-1',
            {
                delete_data_repository: true,
                delete_markdown_repository: false,
                delete_website_repository: true,
                reason: undefined,
            },
            { id: 'user-1' },
        );
    });

    it('keeps everything on "No"', async () => {
        await run(oneRepository, [BOTH, WEBSITE]);

        expect(deleteWork.mock.calls[0][1]).toMatchObject({
            delete_data_repository: false,
            delete_markdown_repository: false,
            delete_website_repository: false,
        });
        expect(printed.join('\n')).not.toContain('Repositories to delete:');
    });

    it('asks about two repositories as before', async () => {
        await run(twoRepositories, [DATA]);

        expect(messages().slice(0, 4)).toEqual([
            DATA,
            MARKDOWN,
            WEBSITE,
            'Reason for deletion (optional):',
        ]);
        expect(asked.slice(0, 3).map((question) => question.default)).toEqual([true, true, true]);
        expect(deleteWork.mock.calls[0][1]).toMatchObject({
            delete_data_repository: false,
            delete_markdown_repository: true,
            delete_website_repository: true,
        });
    });

    it('lists what the API deleted and what it kept, with the reason', async () => {
        await run(twoRepositories, [], {
            deleted_repositories: ['storage/ai-tools'],
            kept_repositories: [
                { repository: 'storage/ai-tools-data', reason: 'used_by_another_work' },
            ],
        });

        const [, answer] = printed.join('\n').split('Deleted repositories:');
        const [deleted, kept] = answer.split('Kept repositories:');
        expect(deleted.trim()).toBe('• storage/ai-tools');
        expect(kept.trim()).toBe('• storage/ai-tools-data: another Work uses it');
    });
});
