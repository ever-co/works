import { Command } from 'commander';
import chalk from 'chalk';
import { workRepositoryNames } from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import { addScriptOptions, confirmAction, type ScriptOptions } from '../../utils/script-command';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';

async function updateWebsite(
    { work, print }: WorkContext,
    options: ScriptOptions,
): Promise<object | null> {
    print('');
    print(chalk.gray('This will:'));
    print(chalk.gray('  • Update the website repository with latest data'));
    print(chalk.gray('  • Sync content from the data repository'));
    print(chalk.gray('  • Prepare the website for deployment'));

    const { website } = workRepositoryNames(work);
    if (website) {
        print(chalk.gray('\nTarget repository:'), chalk.white(website));
    }

    const question = { message: 'Proceed with website update?', default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const response = await runStep(
        {
            start: 'Updating website repository...',
            done: 'Website updated successfully!',
            failed: 'Website update failed',
        },
        () => getApiService().updateWebsite(work.id),
    );
    ensureDone(response);

    print(chalk.gray('Status:'), chalk.white(response.status));
    if (response.message) {
        print(chalk.gray('Message:'), chalk.white(response.message));
    }
    if (response.repository) {
        print(chalk.blue('\nRepository:'), chalk.white(response.repository));
    }
    print(chalk.cyan('\nNext Steps:'));
    print(chalk.gray('  • Check the website repository for updates'));
    print(chalk.gray('  • Use "work deploy" to deploy the website'));
    print(chalk.gray('  • Review the changes before deployment'));

    return {
        id: work.id,
        slug: work.slug,
        status: response.status,
        message: response.message ?? null,
        repository: response.repository ?? null,
    };
}

const command = new Command('update-website').description(
    'Update the website repository for a Work',
);

export const updateWebsiteCommand = addScriptOptions(addWorkArgument(command)).action(
    async (reference: string | undefined, options: ScriptOptions) => {
        await runOnWork({ title: 'Update Website', reference, options, need: 'edit' }, (context) =>
            updateWebsite(context, options),
        );
    },
);
