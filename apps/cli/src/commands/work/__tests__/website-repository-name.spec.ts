import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prompt = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
    getWork: vi.fn(),
    patchWork: vi.fn(),
    checkDeployCapability: vi.fn(),
    getDeployProviders: vi.fn(),
    lookupExistingDeployment: vi.fn(),
    getDeployTeamsForWork: vi.fn(),
    deployWebsite: vi.fn(),
    updateWebsite: vi.fn(),
}));
const promptWorkSelection = vi.hoisted(() => vi.fn());

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({ requireAuth: vi.fn(async () => undefined) }));
vi.mock('../../../utils/terminal', () => ({ canAsk: () => true }));
vi.mock('../../../services/api.service', () => ({ getApiService: () => api }));
vi.mock('../work-prompt.service', () => ({
    canEdit: () => true,
    GenerateStatusType: { GENERATED: 'generated' },
    WorkPromptService: class {
        promptWorkSelection = promptWorkSelection;
        promptDeployProviderSelection = async () => 'example-host';
        formatSelectedWork = () => 'Recipes';
    },
}));

import { deployCommand } from '../deploy';
import { updateWebsiteCommand } from '../update-website';

/** The data is in the account of acme, the README and the website in the one of marie. */
const repositoryNames = {
    data: 'acme/recipes',
    markdown: 'marie/recipes',
    website: 'marie/recipes-website',
};

const workWith = (fields: Record<string, unknown>) => ({
    id: 'work-1',
    slug: 'recipes',
    owner: 'acme',
    generateStatus: { status: 'generated' },
    deployProvider: 'example-host',
    ...fields,
});

describe('the website repository a command names', () => {
    let printed: string[];

    const run = async (command: typeof deployCommand, fields: Record<string, unknown>) => {
        const work = workWith(fields);
        promptWorkSelection.mockResolvedValue({
            cancelled: false,
            role: 'owner',
            isShared: false,
            work,
        });
        api.getWork.mockResolvedValue({ work });
        await command.parseAsync([], { from: 'user' });
        return printed.join('\n');
    };

    beforeEach(() => {
        printed = [];
        prompt.mockResolvedValue({ proceed: false });
        api.checkDeployCapability.mockResolvedValue({ canDeploy: true, isShared: false });
        api.getDeployProviders.mockResolvedValue({
            providers: [{ id: 'example-host', name: 'Example Host', enabled: true }],
        });
        api.lookupExistingDeployment.mockResolvedValue({ found: false });
        api.getDeployTeamsForWork.mockResolvedValue({ status: 'success', teams: [] });
        api.patchWork.mockResolvedValue({ work: workWith({}) });
        vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
            // eslint-disable-next-line no-control-regex
            printed.push(parts.join(' ').replace(/\u001b\[\d+m/g, ''));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ['deploy', deployCommand, 'Source repository:'],
        ['update-website', updateWebsiteCommand, 'Target repository:'],
    ])('is the one the API answers for %s', async (_name, command, label) => {
        const text = await run(command, { repositoryNames });

        expect(text).toContain(`${label} marie/recipes-website`);
    });

    it.each([
        ['deploy', deployCommand, 'Source repository:'],
        ['update-website', updateWebsiteCommand, 'Target repository:'],
    ])('is made from the slug for %s with an older API', async (_name, command, label) => {
        const text = await run(command, {});

        expect(text).toContain(`${label} acme/recipes-website`);
    });

    it('stays the same after a deploy provider was chosen', async () => {
        const text = await run(deployCommand, { repositoryNames, deployProvider: undefined });

        expect(api.patchWork).toHaveBeenCalledWith('work-1', { deployProvider: 'example-host' });
        expect(text).toContain('Source repository: marie/recipes-website');
    });
});
