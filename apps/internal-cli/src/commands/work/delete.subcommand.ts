import { SubCommand, CommandRunner } from 'nest-commander';
import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';
import {
    deleteRepositoryQuestions,
    describeKeptRepositories,
    type WorkRepositoryNames,
} from '@ever-works/cli-shared';
import { WorkRepository, UserRepository } from '@ever-works/agent/database';
import { WorkLifecycleService } from '@ever-works/agent/services';
import { WorkPromptService } from './work-prompt.service';
import { ConfigCheckService } from './config-check.service';
import { handleCliError } from './error';

@SubCommand({
    name: 'delete',
    description: 'Delete a Work and its repositories',
})
export class DeleteSubCommand extends CommandRunner {
    constructor(
        private readonly workRepository: WorkRepository,
        private readonly workPrompt: WorkPromptService,
        private readonly configCheck: ConfigCheckService,
        private readonly workLifecycleService: WorkLifecycleService,
        private readonly userRepository: UserRepository,
    ) {
        super();
    }

    async run(): Promise<void> {
        try {
            console.log(chalk.cyan.bold('\nDelete Work\n'));

            // Check configuration first
            await this.configCheck.requireConfiguration();

            // Select work
            const selection = await this.workPrompt.promptWorkSelection(this.workRepository);
            if (selection.cancelled || !selection.work) {
                console.log(chalk.yellow('\n⚠ Operation cancelled.'));
                return;
            }

            const work = selection.work;
            const role = selection.role!;
            const isShared = selection.isShared!;

            console.log(
                chalk.green(
                    `\n✓ Selected Work: ${this.workPrompt.formatSelectedWork(work, role, isShared)}`,
                ),
            );

            const repositoryNames = {
                data: `${work.getRepoOwner()}/${work.getDataRepo()}`,
                markdown: `${work.getRepoOwner('work')}/${work.getMainRepo()}`,
                website: `${work.getRepoOwner('website')}/${work.getWebsiteRepo()}`,
            } satisfies WorkRepositoryNames;

            // Prompt for deletion options
            const deleteOptions = await this.promptDeleteOptions(repositoryNames);

            // Show what will be deleted
            console.log(chalk.cyan('\n--- Deletion Summary ---'));
            console.log(chalk.gray('Work:'), chalk.white(work.slug));
            console.log(chalk.gray('Owner:'), chalk.white(work.getRepoOwner()));

            const repositoriesToDelete: string[] = [];
            if (deleteOptions.delete_data_repository) {
                repositoriesToDelete.push(repositoryNames.data);
            }
            if (deleteOptions.delete_markdown_repository) {
                repositoriesToDelete.push(repositoryNames.markdown);
            }
            if (deleteOptions.delete_website_repository) {
                repositoriesToDelete.push(repositoryNames.website);
            }

            if (repositoriesToDelete.length > 0) {
                console.log(chalk.gray('\nRepositories to delete:'));
                repositoriesToDelete.forEach((repo) => {
                    console.log(chalk.red(`  • ${repo}`));
                });
            }

            if (deleteOptions.reason) {
                console.log(chalk.gray('\nReason:'), chalk.white(deleteOptions.reason));
            }

            console.log(chalk.red('\n⚠ WARNING: This action is IRREVERSIBLE!'));
            console.log(
                chalk.red(
                    'All data, repositories, and configurations will be permanently deleted.',
                ),
            );

            // Double confirmation
            const firstConfirm = await inquirer.prompt([
                {
                    type: 'confirm',
                    name: 'proceed',
                    message: 'Are you absolutely sure you want to delete this Work?',
                    default: false,
                },
            ]);

            if (!firstConfirm.proceed) {
                console.log(chalk.yellow('\n⚠ Deletion cancelled.'));
                return;
            }

            // Type confirmation
            const typeConfirm = await inquirer.prompt([
                {
                    type: 'input',
                    name: 'confirmation',
                    message: `Type "${work.slug}" to confirm deletion:`,
                    validate: (input) => {
                        if (input !== work.slug) {
                            return `You must type "${work.slug}" exactly to confirm`;
                        }
                        return true;
                    },
                },
            ]);

            if (typeConfirm.confirmation !== work.slug) {
                console.log(chalk.yellow('\n⚠ Deletion cancelled.'));
                return;
            }

            // Perform deletion
            const spinner = ora('Deleting Work and repositories...').start();

            try {
                const user = await this.userRepository.createOrGetLocalUser();

                // Call the agent service method directly
                const result = await this.workLifecycleService.deleteWork(
                    work.id,
                    deleteOptions,
                    user,
                );

                spinner.stop();

                if (result.status === 'error') {
                    console.log(chalk.red('\n✗ Work deletion failed'));
                } else {
                    console.log(chalk.green('\n✓ Work deleted successfully!'));
                }

                console.log(chalk.gray('Status:'), chalk.white(result.status));
                if (result.message) {
                    console.log(chalk.gray('Message:'), chalk.white(result.message));
                }

                if (result.deleted_repositories && result.deleted_repositories.length > 0) {
                    console.log(chalk.gray('\nDeleted repositories:'));
                    result.deleted_repositories.forEach((repo) => {
                        console.log(chalk.gray(`  • ${repo}`));
                    });
                }

                const keptRepositories = describeKeptRepositories(result.kept_repositories);
                if (keptRepositories.length > 0) {
                    console.log(chalk.gray('\nKept repositories:'));
                    keptRepositories.forEach((line) => {
                        console.log(chalk.gray(`  • ${line}`));
                    });
                }
            } catch (error) {
                spinner.stop();
                throw error;
            }
        } catch (error) {
            handleCliError(error, 'Failed to delete Work');
            process.exit(1);
        }
    }

    private async promptDeleteOptions(repositoryNames: WorkRepositoryNames) {
        console.log(chalk.cyan('\n--- Deletion Options ---'));

        const answers = await inquirer.prompt([
            ...deleteRepositoryQuestions(repositoryNames, true),
            {
                type: 'input',
                name: 'reason',
                message: 'Reason for deletion (optional):',
                validate: (input) => {
                    if (input && input.length > 500) {
                        return 'Reason must be less than 500 characters';
                    }
                    return true;
                },
            },
        ]);

        return {
            delete_data_repository: answers.delete_data_repository ?? false,
            delete_markdown_repository: answers.delete_markdown_repository ?? false,
            delete_website_repository: answers.delete_website_repository ?? false,
            reason: answers.reason.trim() || undefined,
        };
    }
}
