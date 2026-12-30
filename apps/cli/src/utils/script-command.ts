import chalk from 'chalk';
import { Command } from 'commander';
import inquirer from 'inquirer';
import type { FleetCliEnvelope, FleetToolErrorBody } from '@ever-works/contracts';
import { FLEET_EXIT, fleetExitFor } from '../commands/fleet/fleet-exit';
import { readFleetCliError } from '../commands/fleet/fleet-output';
import { handleCliError } from './error';
import { canAsk } from './terminal';

/**
 * What a command needs to run from a script as well as at a terminal: `--yes` instead of a
 * confirmation, `--json` for one object on standard output, and an exit code that tells what
 * happened. The envelope and the codes are the ones of `works fleet …`: `0` done, `1` failed or
 * refused, `2` something is missing or wrong on the command line, `124` waited too long.
 */
export interface ScriptOptions {
    json?: boolean;
    yes?: boolean;
}

export function addJsonOption(command: Command): Command {
    return command.option('--json', 'Print one JSON object on standard output, ask nothing');
}

export function addScriptOptions(command: Command): Command {
    command.option('-y, --yes', 'Skip the confirmation');
    return addJsonOption(command);
}

/** For a command that asks for more than a confirmation. */
export function addUnattendedOptions(command: Command): Command {
    command.option(
        '-y, --yes',
        'Ask nothing: use what is given and the usual answers for the rest',
    );
    return addJsonOption(command);
}

type RefusalCode = FleetToolErrorBody['code'] | 'timeout';

/** The command stops here, for a reason the person or the script can act on. */
export class CommandRefusal extends Error {
    constructor(
        readonly code: RefusalCode,
        message: string,
        readonly details?: Record<string, unknown>,
    ) {
        super(message);
        this.name = 'CommandRefusal';
    }

    toBody(): FleetToolErrorBody {
        const body = { code: this.code, hint: this.message } as FleetToolErrorBody;
        if (this.details) {
            body.details = this.details;
        }
        return body;
    }
}

/** Something the command cannot guess was left out and nobody is there to ask. */
export function missingOption(option: string, message: string): CommandRefusal {
    return new CommandRefusal('invalid', message, { option });
}

export interface OptionProblem {
    option: string;
    message: string;
}

/** The check of a question, used on the option that answers it. */
export function checkOption(
    option: string,
    value: string | undefined,
    check: (text: string) => string | boolean,
): OptionProblem[] {
    if (value === undefined) {
        return [];
    }
    const result = check(value);
    if (result === true) {
        return [];
    }
    return [{ option, message: String(result) }];
}

/** Names everything that is missing or wrong at once, so a script is corrected in one go. */
export function refuseProblems(problems: OptionProblem[]): void {
    if (problems.length === 0) {
        return;
    }
    const lines = problems.map(({ option, message }) => `${option}: ${message}`);
    throw new CommandRefusal('invalid', lines.join('\n  '), { problems });
}

/** Reads the options before anything is asked or loaded. A wrong one ends the command. */
export function readCommandLine<T>(read: () => T, options: ScriptOptions): T {
    try {
        return read();
    } catch (error) {
        return failCommand(error, Boolean(options.json));
    }
}

export type Print = (...parts: unknown[]) => void;

/** Lines for a person. With `--json` they stay away from the one object on standard output. */
export function printer(json: boolean): Print {
    if (json) {
        return () => undefined;
    }
    return (...parts) => console.log(...parts);
}

function printEnvelope<T>(envelope: FleetCliEnvelope<T>): void {
    process.stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
}

export function printJson<T>(data: T): void {
    printEnvelope({ ok: true, data });
}

/** Why something failed, in the words a person reads. */
export function reasonOf(error: unknown): string {
    return errorBody(error).hint;
}

function errorBody(error: unknown): FleetToolErrorBody {
    if (error instanceof CommandRefusal) {
        return error.toBody();
    }
    return readFleetCliError(error);
}

/** The API refusing a request is a failure (1); only the command line itself can be wrong (2). */
function exitCodeOf(error: unknown): number {
    if (error instanceof CommandRefusal) {
        return fleetExitFor(error.code);
    }
    return FLEET_EXIT.failed;
}

/** Prints why the command stopped and exits with the code that belongs to it. */
export function failCommand(error: unknown, json = false): never {
    if (json) {
        const body = errorBody(error);
        printEnvelope<never>({ ok: false, error: body });
        console.error(chalk.red(`✗ ${body.hint}`));
    } else if (error instanceof CommandRefusal) {
        console.error(chalk.yellow(`\n⚠ ${error.message}`));
    } else {
        handleCliError(error);
    }
    process.exit(exitCodeOf(error));
}

/** True when the command goes on with what it has: `--yes`, `--json`, or no terminal. */
export function asksNothing(options: ScriptOptions): boolean {
    return Boolean(options.yes) || !canAsk(Boolean(options.json));
}

interface Confirmation {
    message: string;
    /** What Enter answers. */
    default: boolean;
}

/** For a command that changes something before its last question: stops first when nobody can answer. */
export function requireSomeoneToConfirm(options: ScriptOptions): void {
    const isAnswered = Boolean(options.yes) || canAsk(Boolean(options.json));
    if (isAnswered) {
        return;
    }
    throw new CommandRefusal(
        'confirmation_required',
        'This needs a confirmation. Add --yes to go ahead without a question.',
        { option: '--yes' },
    );
}

/** True when the person agrees, or already did with `--yes`. */
export async function confirmAction(
    question: Confirmation,
    options: ScriptOptions,
): Promise<boolean> {
    if (options.yes) {
        return true;
    }
    requireSomeoneToConfirm(options);
    const { proceed } = await inquirer.prompt([{ type: 'confirm', name: 'proceed', ...question }]);
    return proceed;
}
