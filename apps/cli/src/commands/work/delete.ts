import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import {
    deleteRepositoryQuestions,
    describeKeptRepositories,
    holdsDataAndMarkdown,
    repositoriesNotChosen,
    repositoryWords,
    workRepositoryNames,
    type Work,
    type WorkRepositoryNames,
} from '@ever-works/cli-shared';
import { getApiService, type DeleteWorkDto } from '../../services/api.service';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    requireSomeoneToConfirm,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';

interface DeleteOptions extends ScriptOptions {
    deleteDataRepository?: boolean;
    deleteMarkdownRepository?: boolean;
    deleteWebsiteRepository?: boolean;
    force?: boolean;
    reason?: string;
}

function printRepositories(heading: string, lines: string[], print: Print): void {
    if (lines.length === 0) return;
    print(chalk.gray(heading));
    for (const line of lines) {
        print(chalk.gray(`  • ${line}`));
    }
}

function yesOrNo(value: boolean | undefined): string {
    if (value) {
        return 'Yes';
    }
    return 'No';
}

/** What the options already answer. An option for a repository the Work does not have changes nothing. */
function readChoices(options: DeleteOptions, names: WorkRepositoryNames): DeleteWorkDto {
    const isOneRepository = holdsDataAndMarkdown(names);
    const asksForMarkdownAlone =
        isOneRepository && options.deleteMarkdownRepository && !options.deleteDataRepository;
    if (asksForMarkdownAlone) {
        throw new CommandRefusal(
            'invalid',
            `${names.data} holds both the data and the markdown. Use --delete-data-repository to delete it.`,
            { option: '--delete-markdown-repository' },
        );
    }

    const choices: DeleteWorkDto = { reason: options.reason, force_delete: options.force };
    if (names.data) {
        choices.delete_data_repository = options.deleteDataRepository;
    }
    if (names.markdown && !isOneRepository) {
        choices.delete_markdown_repository = options.deleteMarkdownRepository;
    }
    if (names.website) {
        choices.delete_website_repository = options.deleteWebsiteRepository;
    }
    return choices;
}

async function askForChoices(
    given: DeleteWorkDto,
    names: WorkRepositoryNames,
    areNamesCertain: boolean,
): Promise<DeleteWorkDto> {
    const questions = [
        ...deleteRepositoryQuestions(names, false, areNamesCertain),
        {
            type: 'confirm' as const,
            name: 'force_delete' as const,
            message: 'Force delete (skip safety checks)?',
            default: false,
        },
        {
            type: 'input' as const,
            name: 'reason' as const,
            message: 'Reason for deletion (optional):',
        },
    ];
    const open = questions.filter((question) => given[question.name] === undefined);
    const answers: DeleteWorkDto = await inquirer.prompt(open);
    return { ...given, ...answers };
}

function printChoices(
    work: Work,
    choices: DeleteWorkDto,
    names: WorkRepositoryNames,
    print: Print,
): void {
    const areNamesCertain = Boolean(work.repositoryNames);
    const isOneRepository = holdsDataAndMarkdown(names);
    const printChoice = (label: string, value: boolean | undefined) =>
        print(chalk.gray(`${label}:`), chalk.white(yesOrNo(value)));

    print('');
    print(chalk.gray('Work to delete:'), chalk.white(work.slug));
    let dataLabel = `Delete ${repositoryWords('data', names.data, areNamesCertain)}`;
    if (isOneRepository) {
        dataLabel = `Delete ${names.data} (data and markdown)`;
    }
    if (names.data) {
        printChoice(dataLabel, choices.delete_data_repository);
    }
    if (names.markdown && !isOneRepository) {
        const words = repositoryWords('markdown', names.markdown, areNamesCertain);
        printChoice(`Delete ${words}`, choices.delete_markdown_repository);
    }
    if (names.website) {
        const words = repositoryWords('website', names.website, areNamesCertain);
        printChoice(`Delete ${words}`, choices.delete_website_repository);
    }
    printChoice('Force delete', choices.force_delete);
    if (choices.reason) {
        print(chalk.gray('Reason:'), chalk.white(choices.reason));
    }
}

/** The person types the short name and says yes. `--yes` stands for both once the Work is named. */
async function confirmDeletion(work: Work, options: DeleteOptions): Promise<boolean> {
    if (!options.yes) {
        await inquirer.prompt([
            {
                type: 'input',
                name: 'confirmation',
                message: `Type "${work.slug}" to confirm deletion:`,
                validate: (input: string) => {
                    if (input !== work.slug) {
                        return `You must type "${work.slug}" exactly to confirm`;
                    }
                    return true;
                },
            },
        ]);
    }
    const message = chalk.red('Are you absolutely sure you want to delete this Work?');
    return confirmAction({ message, default: false }, options);
}

async function deleteWork(
    { work, print }: WorkContext,
    options: DeleteOptions,
): Promise<object | null> {
    requireSomeoneToConfirm(options);

    print(chalk.red('\n⚠️  WARNING: This action cannot be undone!'));
    print(chalk.gray('This will delete:'));
    print(chalk.gray('  • The Work record from the database'));
    print(chalk.gray('  • Associated data and configurations'));
    print(chalk.gray('  • Note: Git repositories will NOT be deleted automatically'));

    const names = workRepositoryNames(work);
    let choices = readChoices(options, names);
    if (!options.yes) {
        choices = await askForChoices(choices, names, Boolean(work.repositoryNames));
    }
    printChoices(work, choices, names, print);
    const isConfirmed = await confirmDeletion(work, options);
    if (!isConfirmed) {
        return null;
    }

    const deleteDto = {
        reason: choices.reason || undefined,
        force_delete: choices.force_delete ?? false,
        delete_data_repository: choices.delete_data_repository ?? false,
        delete_markdown_repository: choices.delete_markdown_repository ?? false,
        delete_website_repository: choices.delete_website_repository ?? false,
    };
    const response = await runStep(
        {
            start: 'Deleting Work...',
            done: 'Work deleted successfully!',
            failed: 'Work deletion failed',
        },
        () => getApiService().deleteWork(work.id, deleteDto),
    );

    print(chalk.gray('Status:'), chalk.white(response.status));
    if (response.message) {
        print(chalk.gray('Message:'), chalk.white(response.message));
    }
    const deleted = response.deleted_repositories ?? [];
    const kept = response.kept_repositories ?? [];
    printRepositories('\nDeleted repositories:', deleted, print);
    printRepositories('\nKept repositories:', describeKeptRepositories(kept), print);

    const reported = [...deleted, ...kept.map((entry) => entry.repository)];
    const notChosen = repositoriesNotChosen(names, deleteDto, reported);
    if (notChosen.length > 0) {
        print(chalk.yellow('\n⚠ Note: Some repositories were not deleted.'));
        const heading = 'You may want to manually delete them if no longer needed:';
        printRepositories(heading, notChosen, print);
    }

    const repositories = {
        deletedRepositories: deleted,
        keptRepositories: kept,
        notDeletedRepositories: notChosen,
    };
    ensureDone(response, repositories);
    return {
        id: work.id,
        slug: work.slug,
        status: response.status,
        message: response.message ?? null,
        ...repositories,
    };
}

const command = addWorkArgument(new Command('delete').description('Delete a Work'))
    .option('--delete-data-repository', 'Delete the data repository as well')
    .option('--delete-markdown-repository', 'Delete the markdown repository as well')
    .option('--delete-website-repository', 'Delete the website repository as well')
    .option('--force', 'Skip the safety checks of the API')
    .option('--reason <text>', 'Why the Work is deleted');

export const deleteCommand = addScriptOptions(command).action(
    async (reference: string | undefined, options: DeleteOptions) => {
        const isNameRequired = Boolean(options.yes);
        await runOnWork(
            { title: 'Delete Work', reference, options, need: 'delete', isNameRequired },
            (context) => deleteWork(context, options),
        );
    },
);
