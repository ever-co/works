import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { getApiService } from '../../services/api.service';
import {
    addJsonOption,
    CommandRefusal,
    failCommand,
    printer,
    printJson,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { requireSignIn } from './open-work';
import { Work, WorkMemberRole } from './work-prompt.service';
import { describeWork, loadAllWorks } from './works';

interface ListOptions extends ScriptOptions {
    limit: string;
    search?: string;
    all?: boolean;
}

interface WorkPage {
    works: Work[];
    /** How many Works there are, also when fewer are shown. */
    total: number;
}

// Security: validate --limit before use to prevent NaN from reaching API query params
function readLimit(value: string): number {
    const limit = parseInt(value, 10);
    const isUsable = Number.isFinite(limit) && limit > 0;
    if (!isUsable) {
        throw new CommandRefusal('invalid', '--limit must be a positive integer', {
            option: '--limit',
        });
    }
    return limit;
}

async function loadPage(options: ListOptions): Promise<WorkPage> {
    if (options.all) {
        const works = await loadAllWorks(options.search);
        return { works, total: works.length };
    }
    const response = await getApiService().getWorks({
        limit: readLimit(options.limit),
        search: options.search,
    });
    const works = response.works || [];
    return { works, total: response.total ?? works.length };
}

async function loadWithSpinner(options: ListOptions): Promise<WorkPage> {
    const spinner = ora('Loading Works...').start();
    try {
        const page = await loadPage(options);
        spinner.succeed(`Found ${page.total} Works`);
        return page;
    } catch (error) {
        spinner.fail('Failed to load Works');
        throw error;
    }
}

function printNoWorks(options: ListOptions, print: Print): void {
    if (options.search) {
        print(chalk.yellow(`\n⚠ No Work matches "${options.search}".`));
        return;
    }
    print(chalk.yellow('\n⚠ No Works found.'));
    print(chalk.gray('Create your first Work with: works work create'));
}

function printWork(work: Work, position: number, print: Print): void {
    const role = work.userRole || WorkMemberRole.OWNER;
    const isShared = role !== WorkMemberRole.OWNER;
    const roleLabel = isShared ? chalk.magenta(`[${role}]`) : chalk.gray(`[${role}]`);

    print(chalk.white(`${position}. ${work.name} ${roleLabel}`));
    print(chalk.gray(`   Slug: ${work.slug}`));
    print(chalk.gray(`   ID: ${work.id}`));
    print(chalk.gray(`   Owner: ${work.owner}${work.organization ? ' (Organization)' : ''}`));
    print(chalk.gray(`   Description: ${work.description}`));
    if (work.website) {
        print(chalk.blue(`   Website: ${work.website}`));
    }
    print('');
}

function printTotal({ works, total }: WorkPage, print: Print): void {
    const ownedCount = works.filter(
        (work) => work.userRole === WorkMemberRole.OWNER || !work.userRole,
    ).length;
    const sharedCount = works.length - ownedCount;
    const counts = `${ownedCount} owned, ${sharedCount} shared with you`;

    if (works.length >= total) {
        print(chalk.cyan(`Total: ${total} Works`) + chalk.gray(` (${counts})`));
        return;
    }
    print(
        chalk.cyan(`Total: ${total} Works`) +
            chalk.gray(` (the first ${works.length} are shown: ${counts})`),
    );
    print(chalk.gray('Add --all to see every Work, or --search to find one.'));
}

function printPage(page: WorkPage, options: ListOptions, print: Print): void {
    if (page.works.length === 0) {
        printNoWorks(options, print);
        return;
    }
    print(chalk.cyan('\nWorks:'));
    print(chalk.gray('─'.repeat(50)));
    page.works.forEach((work, index) => printWork(work, index + 1, print));
    print(chalk.gray('─'.repeat(50)));
    printTotal(page, print);
}

const command = new Command('list')
    .description('List all Works')
    .option('--limit <limit>', 'Limit number of results', '20')
    .option('--search <text>', 'Only the Works with this text in name, short name or description')
    .option('--all', 'Every Work, whatever the limit');

export const listCommand = addJsonOption(command).action(async (options: ListOptions) => {
    const json = Boolean(options.json);
    const print = printer(json);
    try {
        print(chalk.cyan.bold('\nWork List\n'));
        readLimit(options.limit);
        await requireSignIn(json);

        const page = await loadWithSpinner(options);
        printPage(page, options, print);
        if (json) {
            printJson({ total: page.total, works: page.works.map(describeWork) });
        }
    } catch (error) {
        failCommand(error, json);
    }
});
