import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command } from 'commander';

const prompt = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
    getWorks: vi.fn(),
    getWork: vi.fn(),
    deleteWork: vi.fn(),
    updateWork: vi.fn(),
    checkDeployCapability: vi.fn(),
    getDeployProviders: vi.fn(),
    lookupExistingDeployment: vi.fn(),
    getDeployTeamsForWork: vi.fn(),
    deployWebsite: vi.fn(),
    getWorkPlugins: vi.fn(),
    enableWorkPlugin: vi.fn(),
    disableWorkPlugin: vi.fn(),
}));

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token' })),
}));
vi.mock('../../../services/api.service', () => ({
    getApiService: () => api,
    GenerationMethod: { CREATE_UPDATE: 'create-update', RECREATE: 'recreate' },
}));
vi.mock('../../../utils/terminal', () => ({ canAsk: () => false }));

import { deleteCommand } from '../delete';
import { deployCommand } from '../deploy';
import { pluginsCommand } from '../plugins';
import { statusCommand } from '../status';
import { updateCommand } from '../update';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

describe('a Work command in a script', () => {
    let written: string;

    /** The exit code and the object on standard output. */
    const run = async (command: Command, args: string[]) => {
        written = '';
        let code = 0;
        try {
            await command.parseAsync(args, { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            code = error.code;
        }
        const output = written ? JSON.parse(written) : null;
        return { code, output };
    };

    beforeEach(() => {
        const work = {
            id: 'work-1',
            slug: 'recipes',
            name: 'Recipes',
            owner: 'anna',
            userRole: 'owner',
            generateStatus: { status: 'error', error: 'No answer from the model.' },
        };
        api.getWorks.mockResolvedValue({ works: [work], total: 1 });
        api.getWork.mockResolvedValue({ work });
        api.deleteWork.mockReset().mockResolvedValue({ status: 'success', message: 'Deleted' });
        api.updateWork.mockReset().mockResolvedValue({ status: 'success', message: 'Started' });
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
        expect(prompt).not.toHaveBeenCalled();
        vi.restoreAllMocks();
    });

    it('stops with exit code 2 when no Work is named', async () => {
        const { code, output } = await run(statusCommand, ['--json']);

        expect(code).toBe(2);
        expect(output.error).toMatchObject({ code: 'invalid', details: { option: '<work>' } });
    });

    it('stops with exit code 2 before a change nobody confirmed', async () => {
        const { code, output } = await run(updateCommand, ['recipes', '--json']);

        expect(code).toBe(2);
        expect(output.error.code).toBe('confirmation_required');
        expect(api.updateWork).not.toHaveBeenCalled();
    });

    it('goes ahead with --yes and prints one object', async () => {
        const { code, output } = await run(updateCommand, ['recipes', '--yes', '--json']);

        expect(code).toBe(0);
        expect(output).toMatchObject({ ok: true, data: { id: 'work-1', method: 'create-update' } });
    });

    it('never deletes without the name of the Work', async () => {
        const unnamed = await run(deleteCommand, ['--yes']);
        expect(unnamed.code).toBe(2);
        expect(api.deleteWork).not.toHaveBeenCalled();

        const named = await run(deleteCommand, ['recipes', '--yes']);
        expect(named.code).toBe(0);
        expect(api.deleteWork).toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({ force_delete: false, delete_data_repository: false }),
        );
    });

    it('tells with --wait that the generation failed', async () => {
        const now = await run(statusCommand, ['recipes', '--json']);
        expect(now.code).toBe(0);
        expect(now.output.data.generationStatus).toBe('error');

        const waited = await run(statusCommand, ['recipes', '--json', '--wait']);
        expect(waited.code).toBe(1);
        expect(waited.output.error.hint).toBe('No answer from the model.');
    });

    describe('that deploys', () => {
        beforeEach(() => {
            const work = {
                id: 'work-1',
                slug: 'recipes',
                deployProvider: 'vercel',
                generateStatus: { status: 'generated' },
            };
            api.getWork.mockResolvedValue({ work });
            api.checkDeployCapability.mockResolvedValue({ canDeploy: true });
            api.getDeployProviders.mockResolvedValue({ providers: [] });
            api.lookupExistingDeployment.mockResolvedValue({ found: false });
            api.deployWebsite.mockReset();
        });

        it.each([
            { args: ['--team', 'bakery'], method: api.getDeployTeamsForWork },
            { args: ['--provider', 'vercel'], method: api.getDeployProviders },
        ])('says that the list behind $args.0 could not be read', async ({ args, method }) => {
            method.mockRejectedValue({ response: { status: 503 }, message: 'Unavailable' });

            const { code } = await run(deployCommand, ['recipes', '--yes', '--json', ...args]);

            expect(code).toBe(1);
            expect(api.deployWebsite).not.toHaveBeenCalled();
        });
    });

    describe('that changes two plugins at once', () => {
        const swap = ['recipes', '--enable', 'new-search', '--disable', 'old-search', '--json'];

        beforeEach(() => {
            const plugin = { category: 'search', capabilities: ['search'] };
            const plugins = [
                { ...plugin, pluginId: 'new-search', name: 'New', workEnabled: false },
                { ...plugin, pluginId: 'old-search', name: 'Old', workEnabled: true },
            ];
            api.getWorkPlugins.mockResolvedValue({ plugins });
            api.enableWorkPlugin.mockReset().mockResolvedValue({});
            api.disableWorkPlugin.mockReset().mockResolvedValue({});
        });

        it('changes nothing before both are confirmed', async () => {
            const { code } = await run(pluginsCommand, swap);

            expect(code).toBe(2);
            expect(api.enableWorkPlugin).not.toHaveBeenCalled();
        });

        it('changes nothing when one of them is unknown', async () => {
            const args = ['recipes', '--enable', 'new-search', '--disable', 'typo', '--yes'];
            const { code } = await run(pluginsCommand, [...args, '--json']);

            expect(code).toBe(1);
            expect(api.enableWorkPlugin).not.toHaveBeenCalled();
        });

        it('changes both with --yes', async () => {
            const { code } = await run(pluginsCommand, [...swap, '--yes']);

            expect(code).toBe(0);
            expect(api.enableWorkPlugin).toHaveBeenCalledWith('work-1', 'new-search', {});
            expect(api.disableWorkPlugin).toHaveBeenCalledWith('work-1', 'old-search');
        });
    });
});
