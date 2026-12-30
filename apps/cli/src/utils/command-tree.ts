import type { Command } from 'commander';

/** The command, its subcommands and theirs. */
export function withSubcommands(command: Command): Command[] {
    return [command, ...command.commands.flatMap(withSubcommands)];
}
