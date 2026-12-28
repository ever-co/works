import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import { completionTree } from '../../commands/fleet/completion';
import { addVersionToCommands } from '../version-option';

describe('the version behind a command', () => {
    let written: string;
    let program: Command;
    const install = vi.fn();

    beforeEach(() => {
        written = '';
        install.mockReset();
        const create = new Command('create').action(() => undefined);
        const installPlugin = new Command('install')
            .option('--version <semver>', 'Exact version')
            .action((options) => install(options.version));
        program = new Command('works')
            .version('0.1.5')
            .addCommand(new Command('work').addCommand(create))
            .addCommand(new Command('plugins').addCommand(installPlugin))
            .enablePositionalOptions();
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            written += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Error(`exit ${code}`);
        });

        addVersionToCommands(program, '0.1.5');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const works = (...args: string[]) => program.parseAsync(args, { from: 'user' });

    it.each([
        ['-V'],
        ['work', '-V'],
        ['work', 'create', '-V'],
        ['work', 'create', '--version'],
        ['plugins', 'install', '-V'],
    ])('is printed for %s %s %s', async (...args) => {
        await expect(works(...args)).rejects.toThrow('exit 0');
        expect(written).toBe('0.1.5\n');
    });

    it('leaves a command its own --version', async () => {
        await works('plugins', 'install', '--version', '1.2.0');

        expect(install).toHaveBeenCalledWith('1.2.0');
        expect(written).toBe('');
    });

    it('stays out of the help and the completion of the commands', () => {
        const work = program.commands[0];

        expect(work.commands[0].helpInformation()).not.toContain('--version');
        expect(completionTree(work).options).toEqual([]);
    });
});
