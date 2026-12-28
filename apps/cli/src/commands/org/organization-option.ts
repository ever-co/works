import { Command, Option } from 'commander';
import {
    chooseOrganization,
    ORGANIZATION_VARIABLE,
    PERSONAL_WORKSPACE,
    requestOrganization,
} from '../../services/organization-scope';

const ORGANIZATION_FLAG = '--org';
const USAGE_ERROR = { exitCode: 2, code: 'works.organization' };

function organizationOption(): Option {
    return new Option(
        `${ORGANIZATION_FLAG} <short-name>`,
        `Organization for this one command, or "${PERSONAL_WORKSPACE}" (default: $${ORGANIZATION_VARIABLE}, then "works org use")`,
    );
}

function withSubcommands(command: Command): Command[] {
    return [command, ...command.commands.flatMap(withSubcommands)];
}

function hasOwnFlag(command: Command): boolean {
    return command.options.some((option) => option.long === ORGANIZATION_FLAG);
}

function lineage(command: Command): Command[] {
    if (!command.parent) {
        return [command];
    }
    return [command, ...lineage(command.parent)];
}

/** Stops before the first request, with the exit code of a usage error. */
function refuseUnreadableChoice(command: Command): void {
    try {
        chooseOrganization();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        command.error(`error: ${message}`, USAGE_ERROR);
    }
}

/**
 * Adds `--org` before the group (`works --org acme work create`) and after the command
 * (`works work create --org acme`), except to `commandsWithoutOrganization`. A command that has
 * its own `--org` keeps it: in `works fleet runners install` it names an account of the git
 * provider.
 *
 * Positional options are what makes that possible. Without them the program takes every `--org`
 * and `--version` on the line for itself, wherever it stands.
 */
export function addOrganizationOption(
    program: Command,
    commandsWithoutOrganization: Command[],
): void {
    const unscopedCommands = commandsWithoutOrganization.flatMap(withSubcommands);
    const scopedCommands = program.commands
        .flatMap(withSubcommands)
        .filter((command) => !unscopedCommands.includes(command));
    // A group reads the options that stand behind its commands, so it takes the flag only when
    // every one of its commands does. It would swallow the `--org` of `runners install` otherwise.
    const takesFlag = (command: Command) =>
        scopedCommands.includes(command) && !hasOwnFlag(command);
    const extendedCommands = scopedCommands.filter((command) =>
        withSubcommands(command).every(takesFlag),
    );
    const carriers = new Set<Command>([program, ...extendedCommands]);

    program.enablePositionalOptions();
    for (const carrier of carriers) {
        carrier.addOption(organizationOption());
    }

    program.hook('preAction', (_program, command) => {
        const carrier = lineage(command).find(
            (candidate) => carriers.has(candidate) && candidate.opts().org !== undefined,
        );
        requestOrganization(carrier?.opts().org);
        if (carrier || scopedCommands.includes(command)) {
            refuseUnreadableChoice(command);
        }
    });
}
