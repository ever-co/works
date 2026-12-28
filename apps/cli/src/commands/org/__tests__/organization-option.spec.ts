import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import { chooseOrganization, ORGANIZATION_VARIABLE } from '../../../services/organization-scope';
import { addOrganizationOption } from '../organization-option';

interface Run {
    command: string;
    organization: string | null;
    options: Record<string, unknown>;
}

describe('the --org option', () => {
    let runs: Run[];

    function leaf(name: string): Command {
        const command = new Command(name).exitOverride().configureOutput({ writeErr: () => {} });
        return command.action(() => {
            const organization = chooseOrganization('saved-co').slug;
            runs.push({ command: name, organization, options: command.opts() });
        });
    }

    async function works(...args: string[]): Promise<Run> {
        const login = leaf('login');
        const create = leaf('create');
        const installRunner = leaf('install').option('--org <login>', 'GitHub organization');
        const installPlugin = leaf('add').option('--version <semver>', 'Exact version');
        const auth = new Command('auth').addCommand(login);
        const program = new Command('works')
            .exitOverride()
            .version('0.1.5')
            .addCommand(auth)
            .addCommand(new Command('work').addCommand(create))
            .addCommand(new Command('runners').addCommand(installRunner))
            .addCommand(new Command('plugins').addCommand(installPlugin));

        addOrganizationOption(program, [auth]);
        await program.parseAsync(args, { from: 'user' });
        return runs[runs.length - 1];
    }

    beforeEach(() => {
        runs = [];
        vi.stubEnv(ORGANIZATION_VARIABLE, '');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('works before the group and after the command', async () => {
        expect((await works('--org', 'acme', 'work', 'create')).organization).toBe('acme');
        expect((await works('work', 'create', '--org', 'acme')).organization).toBe('acme');
        expect((await works('work', '--org', 'acme', 'create')).organization).toBe('acme');
    });

    it('is forgotten by the next command', async () => {
        await works('work', 'create', '--org', 'acme');
        expect((await works('work', 'create')).organization).toBe('saved-co');
    });

    it('leaves a command its own --org and --version', async () => {
        const runner = await works('--org', 'acme', 'runners', 'install', '--org', 'acme-github');
        expect(runner.organization).toBe('acme');
        expect(runner.options.org).toBe('acme-github');

        const plugin = await works('plugins', 'add', '--version', '1.2.0');
        expect(plugin.options.version).toBe('1.2.0');
    });

    it('is not offered to a command that has no use for it', async () => {
        await expect(works('auth', 'login', '--org', 'acme')).rejects.toThrow('unknown option');
    });

    it('stops with exit code 2 before the command runs when the name cannot be one', async () => {
        const refusal = works('work', 'create', '--org', 'Acme Ltd');
        await expect(refusal).rejects.toMatchObject({ exitCode: 2 });
        expect(runs).toHaveLength(0);
    });
});
