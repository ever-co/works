import chalk from 'chalk';
import { Command } from 'commander';
import ora from 'ora';
import { WorkMemberRole, type Work, type WorkSelection } from '@ever-works/cli-shared';
import {
    CommandRefusal,
    failCommand,
    missingOption,
    printer,
    printJson,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { canAsk } from '../../utils/terminal';
import { getCredentials, requireAuth } from '../auth';
import type { Credentials } from '../auth/credentials.service';
import { canDelete, canEdit, WorkPromptService } from './work-prompt.service';
import { findWork } from './works';

export function addWorkArgument(command: Command): Command {
    return command.argument(
        '[work]',
        'Short name or id of the Work; without it you pick one from a list',
    );
}

/** Like {@link requireAuth}, but a script with `--json` also gets its object when nobody is signed in. */
export async function requireSignIn(json: boolean): Promise<Credentials> {
    if (!json) {
        return requireAuth();
    }
    const credentials = await getCredentials();
    if (!credentials) {
        throw new CommandRefusal(
            'permission_denied',
            'Not authenticated. Please run "works auth login" first.',
        );
    }
    return credentials;
}

async function selectWork(
    { reference, options, isNameRequired }: WorkCommandRequest,
    prompts: WorkPromptService,
): Promise<WorkSelection> {
    if (reference) {
        const work = await findWork(reference);
        const role = work.userRole ?? WorkMemberRole.OWNER;
        return { work, cancelled: false, role, isShared: role !== WorkMemberRole.OWNER };
    }
    const canPick = !isNameRequired && canAsk(Boolean(options.json));
    if (!canPick) {
        throw missingOption(
            '<work>',
            'Name the Work: its short name or its id. "works work list --all" shows both.',
        );
    }
    return prompts.promptWorkSelection();
}

export type WorkNeed = 'read' | 'edit' | 'delete';

function requireRole(role: WorkMemberRole | undefined, need: WorkNeed): void {
    if (need === 'edit' && !canEdit(role)) {
        throw new CommandRefusal(
            'permission_denied',
            `You do not have permission to perform this action.\n  Your role: ${role}. Required: editor or higher.`,
        );
    }
    if (need === 'delete' && !canDelete(role)) {
        throw new CommandRefusal(
            'permission_denied',
            `Only the Work owner can delete a Work.\n  Your role: ${role}.`,
        );
    }
}

export interface WorkContext {
    work: Work;
    json: boolean;
    print: Print;
}

interface WorkCommandRequest {
    title: string;
    /** The Work named on the command line, if any. */
    reference: string | undefined;
    options: ScriptOptions;
    need: WorkNeed;
    /** Never a pick from the list: the command goes ahead without asking about the Work again. */
    isNameRequired?: boolean;
    /** The command writes a file to standard output, so no line for a person may stand there. */
    isOutputTaken?: boolean;
}

/**
 * Runs a command on one Work: the one named on the command line, or the one picked from the
 * list. `run` answers what `--json` prints, or null when the person stopped at a question.
 */
export async function runOnWork(
    request: WorkCommandRequest,
    run: (context: WorkContext) => Promise<object | null>,
): Promise<void> {
    const json = Boolean(request.options.json);
    const isQuiet = json || Boolean(request.isOutputTaken);
    const print = printer(isQuiet);
    try {
        print(chalk.cyan.bold(`\n${request.title}\n`));
        await requireSignIn(json);

        const prompts = new WorkPromptService();
        const { work, cancelled, role, isShared } = await selectWork(request, prompts);
        if (cancelled || !work) {
            print(chalk.yellow('\nOperation cancelled.'));
            return;
        }
        const label = prompts.formatSelectedWork(work, role!, isShared!);
        print(chalk.green(`\n✓ Selected Work: ${label}`));
        requireRole(role, request.need);

        const result = await run({ work, json, print });
        if (!result) {
            print(chalk.yellow('\nOperation cancelled.'));
            return;
        }
        if (json) {
            printJson(result);
        }
    } catch (error) {
        failCommand(error, json);
    }
}

interface ApiAnswer {
    status: string;
    message?: string;
}

interface StepLabels {
    start: string;
    done: string;
    failed: string;
}

/** A request whose answer is the result itself, behind the same spinner as {@link runStep}. */
export async function loadStep<T>(labels: StepLabels, request: () => Promise<T>): Promise<T> {
    const spinner = ora(labels.start).start();
    try {
        const answer = await request();
        spinner.succeed(labels.done);
        return answer;
    } catch (error) {
        spinner.fail(labels.failed);
        throw error;
    }
}

/** One request to the API behind a spinner, which writes to standard error. */
export async function runStep<T extends ApiAnswer>(
    labels: StepLabels,
    request: () => Promise<T>,
): Promise<T> {
    const spinner = ora(labels.start).start();
    try {
        const answer = await request();
        if (answer.status === 'error') {
            spinner.fail(labels.failed);
        } else {
            spinner.succeed(labels.done);
        }
        return answer;
    } catch (error) {
        spinner.fail(labels.failed);
        throw error;
    }
}

/** The API can answer a request and still say in its body that the action failed. */
export function ensureDone(answer: ApiAnswer, details?: Record<string, unknown>): void {
    if (answer.status !== 'error') {
        return;
    }
    const message = answer.message || 'The API returned an error status.';
    throw new CommandRefusal('operation_failed', message, details);
}
