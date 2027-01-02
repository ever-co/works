import { Command } from 'commander';
import chalk from 'chalk';
import { getApiService } from '../../services/api.service';
import { addScriptOptions, confirmAction, type ScriptOptions } from '../../utils/script-command';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';

async function regenerateMarkdown(
    { work, print }: WorkContext,
    options: ScriptOptions,
): Promise<object | null> {
    print('');
    print(chalk.gray('This will:'));
    print(chalk.gray('  • Regenerate the README.md file for the Work'));
    print(chalk.gray('  • Update the data repository with new markdown content'));
    print(chalk.gray('  • Preserve existing data while updating the presentation'));

    const question = { message: 'Proceed with markdown regeneration?', default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const response = await runStep(
        {
            start: 'Regenerating markdown...',
            done: 'Markdown regeneration completed successfully!',
            failed: 'Markdown regeneration failed',
        },
        () => getApiService().regenerateMarkdown(work.id),
    );
    ensureDone(response);

    print(chalk.gray('Status:'), chalk.white(response.status));
    if (response.message) {
        print(chalk.yellow('\n⚠ Warning:'), chalk.white(response.message));
    }
    print(chalk.cyan('\nNext Steps:'));
    print(chalk.gray('  • Check your data repository for the updated README.md'));
    print(chalk.gray('  • Review the changes and commit if satisfied'));
    print(chalk.gray('  • Use "work update-website" to update the website'));

    return {
        id: work.id,
        slug: work.slug,
        status: response.status,
        message: response.message ?? null,
    };
}

const command = new Command('regenerate-markdown').description(
    'Regenerate readme markdown file for a Work',
);

export const regenerateMarkdownCommand = addScriptOptions(addWorkArgument(command)).action(
    async (reference: string | undefined, options: ScriptOptions) => {
        await runOnWork(
            {
                title: 'Regenerate Markdown Files',
                reference,
                options,
                need: 'edit',
            },
            (context) => regenerateMarkdown(context, options),
        );
    },
);
