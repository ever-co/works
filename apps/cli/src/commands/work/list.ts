import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { requireAuth } from '../auth';
import { getApiService } from '../../services/api.service';
import { Work, WorkMemberRole } from './work-prompt.service';
import { handleCliError } from '../../utils/error';

export const listCommand = new Command('list')
    .description('List all Works')
    .option('--limit <limit>', 'Limit number of results', '20')
    .action(async (options) => {
        try {
            console.log(chalk.cyan.bold('\nWork List\n'));

            // Security: validate --limit before use to prevent NaN from reaching API query params
            let limitValue: number | undefined = undefined;
            if (options.limit !== undefined) {
                const parsed = parseInt(options.limit, 10);
                if (isNaN(parsed) || parsed <= 0 || !isFinite(parsed)) {
                    console.error(chalk.red('Error: --limit must be a positive integer'));
                    process.exit(1);
                }
                limitValue = parsed;
            }

            // Ensure user is authenticated
            await requireAuth();

            const apiService = getApiService();
            const spinner = ora('Loading Works...').start();

            try {
                const response = await apiService.getWorks({
                    limit: limitValue,
                });
                const works: Work[] = response.works || [];

                spinner.succeed(`Found ${works.length} Works`);

                if (works.length === 0) {
                    console.log(chalk.yellow('\n⚠ No Works found.'));
                    console.log(chalk.gray('Create your first Work with: ever-works work create'));
                    return;
                }

                console.log(chalk.cyan('\nWorks:'));
                console.log(chalk.gray('─'.repeat(50)));

                const ownedCount = works.filter(
                    (d) => d.userRole === WorkMemberRole.OWNER || !d.userRole,
                ).length;
                const sharedCount = works.length - ownedCount;

                works.forEach((dir, index) => {
                    const role = dir.userRole || WorkMemberRole.OWNER;
                    const isShared = role !== WorkMemberRole.OWNER;
                    const roleLabel = isShared
                        ? chalk.magenta(`[${role}]`)
                        : chalk.gray(`[${role}]`);

                    console.log(chalk.white(`${index + 1}. ${dir.name} ${roleLabel}`));
                    console.log(chalk.gray(`   Slug: ${dir.slug}`));
                    console.log(
                        chalk.gray(
                            `   Owner: ${dir.owner}${dir.organization ? ' (Organization)' : ''}`,
                        ),
                    );
                    console.log(chalk.gray(`   Description: ${dir.description}`));
                    if (dir.website) {
                        console.log(chalk.blue(`   Website: ${dir.website}`));
                    }
                    console.log('');
                });

                console.log(chalk.gray('─'.repeat(50)));
                console.log(
                    chalk.cyan(`Total: ${works.length} Works`) +
                        chalk.gray(` (${ownedCount} owned, ${sharedCount} shared with you)`),
                );
            } catch (error) {
                spinner.fail('Failed to load Works');
                throw error;
            }
        } catch (error) {
            handleCliError(error);

            process.exit(1);
        }
    });
