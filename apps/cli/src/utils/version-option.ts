import type { Command } from 'commander';
import { withSubcommands } from './command-tree';

const DESCRIPTION = 'output the version number';

function hasOwnVersion(command: Command): boolean {
    return command.options.some((option) => option.long === '--version');
}

/**
 * Prints the version for `works work create -V` as for `works -V`: with positional options the
 * program itself no longer reads what stands behind a command. It stays out of the help of the
 * commands. A command with a `--version` of its own (`plugins install --version 1.2.0`) keeps it,
 * and its group takes `-V` only, because a group reads the options that stand behind its commands.
 */
export function addVersionToCommands(program: Command, version: string): void {
    const commands = program.commands.flatMap(withSubcommands);
    const shortOnly = new Set(
        commands.filter((command) => withSubcommands(command).some(hasOwnVersion)),
    );
    for (const command of commands) {
        let flags = '-V, --version';
        if (shortOnly.has(command)) {
            flags = '-V';
        }
        command.version(version, flags, DESCRIPTION);
        command.options[command.options.length - 1].hideHelp();
    }
}
