import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import {
    getApiService,
    GenerationMethod,
    type UpdateItemsGeneratorDto,
} from '../../services/api.service';
import { addScriptOptions, confirmAction, type ScriptOptions } from '../../utils/script-command';
import { canAsk } from '../../utils/terminal';
import { acceptMethod, METHOD_HELP, METHODS, readMethod } from './generation-method';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';

interface UpdateOptions extends ScriptOptions {
    method?: string;
    pullRequest?: boolean;
}

/** What was left out is asked, or takes the answer the question suggests when nobody is asked. */
async function readUpdate(options: UpdateOptions): Promise<UpdateItemsGeneratorDto> {
    const method = readMethod(options.method);
    const usesDefaults = Boolean(options.yes) || !canAsk(Boolean(options.json));
    if (usesDefaults) {
        return {
            generation_method: method ?? GenerationMethod.CREATE_UPDATE,
            update_with_pull_request: options.pullRequest ?? false,
        };
    }

    const answers = await inquirer.prompt([
        {
            type: 'list',
            name: 'generation_method',
            message: 'Generation method:',
            choices: METHODS,
            default: GenerationMethod.CREATE_UPDATE,
            when: method === undefined,
        },
        {
            type: 'confirm',
            name: 'update_with_pull_request',
            message: 'Update with pull request?',
            default: false,
            when: options.pullRequest === undefined,
        },
    ]);
    return {
        generation_method: method ?? answers.generation_method,
        update_with_pull_request: options.pullRequest ?? answers.update_with_pull_request,
    };
}

async function updateWork(
    { work, print }: WorkContext,
    options: UpdateOptions,
): Promise<object | null> {
    const update = await readUpdate(options);

    const isAccepted = await acceptMethod(update.generation_method, options);
    if (!isAccepted) {
        return null;
    }

    let pullRequestLabel = 'No';
    if (update.update_with_pull_request) {
        pullRequestLabel = 'Yes';
    }
    print('');
    print(chalk.gray('Work:'), chalk.white(work.slug));
    print(chalk.gray('Generation Method:'), chalk.white(update.generation_method));
    print(chalk.gray('Use Pull Request:'), chalk.white(pullRequestLabel));

    const question = { message: 'Proceed with update?', default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const response = await runStep(
        {
            start: 'Starting update process...',
            done: 'Update process started!',
            failed: 'Update failed',
        },
        () => getApiService().updateWork(work.id, update),
    );
    ensureDone(response);

    print(chalk.gray('Status:'), chalk.white(response.status));
    if (response.message) {
        print(chalk.gray('Message:'), chalk.white(response.message));
    }
    return {
        id: work.id,
        slug: work.slug,
        method: update.generation_method,
        pullRequest: update.update_with_pull_request,
        status: response.status,
        message: response.message ?? null,
    };
}

const command = addWorkArgument(
    new Command('update').description('Update a Work and its repository'),
)
    .option('--method <method>', METHOD_HELP)
    .option('--pull-request', 'Update with a pull request');

export const updateCommand = addScriptOptions(command).action(
    async (reference: string | undefined, options: UpdateOptions) => {
        await runOnWork({ title: 'Update Work', reference, options, need: 'edit' }, (context) =>
            updateWork(context, options),
        );
    },
);
