import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { getApiService } from '../../services/api.service';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    missingOption,
    type ScriptOptions,
} from '../../utils/script-command';
import { canAsk } from '../../utils/terminal';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';

interface RemoveItemOptions extends ScriptOptions {
    item?: string;
    reason?: string;
}

interface RemoveItemAnswers {
    slug: string;
    reason?: string;
}

function validateItemSlug(input: string): string | true {
    if (!input.trim()) return 'Item slug is required';
    if (!/^[a-z0-9-]+$/.test(input)) {
        return 'Item slug must contain only lowercase letters, numbers, and hyphens';
    }
    return true;
}

async function askForItem(options: RemoveItemOptions): Promise<RemoveItemAnswers> {
    const answers = await inquirer.prompt([
        {
            type: 'input',
            name: 'item_slug',
            message: 'Item slug to remove:',
            validate: validateItemSlug,
        },
        {
            type: 'input',
            name: 'reason',
            message: 'Reason for removal (optional):',
            when: options.reason === undefined,
        },
    ]);
    return { slug: answers.item_slug, reason: options.reason ?? answers.reason };
}

async function readItem(options: RemoveItemOptions): Promise<RemoveItemAnswers> {
    if (options.item === undefined) {
        if (!canAsk(Boolean(options.json))) {
            throw missingOption('--item', 'Name the item to remove with --item <slug>.');
        }
        return askForItem(options);
    }
    const verdict = validateItemSlug(options.item);
    if (verdict !== true) {
        throw new CommandRefusal('invalid', `--item: ${verdict}`, { option: '--item' });
    }
    return { slug: options.item, reason: options.reason };
}

async function removeItem(
    { work, print }: WorkContext,
    options: RemoveItemOptions,
): Promise<object | null> {
    const item = await readItem(options);

    print('');
    print(chalk.gray('Work:'), chalk.white(work.slug));
    print(chalk.gray('Item slug to remove:'), chalk.white(item.slug));
    if (item.reason) {
        print(chalk.gray('Reason:'), chalk.white(item.reason));
    }

    const message = chalk.red('Are you sure you want to remove this item?');
    const isConfirmed = await confirmAction({ message, default: false }, options);
    if (!isConfirmed) {
        return null;
    }

    const response = await runStep(
        {
            start: 'Removing item...',
            done: 'Item removed successfully!',
            failed: 'Item removal failed',
        },
        () =>
            getApiService().removeItem(work.id, {
                item_slug: item.slug,
                reason: item.reason || undefined,
            }),
    );
    ensureDone(response);

    print(chalk.gray('Status:'), chalk.white(response.status));
    if (response.message) {
        print(chalk.gray('Message:'), chalk.white(response.message));
    }
    return {
        id: work.id,
        slug: work.slug,
        item: item.slug,
        status: response.status,
        message: response.message ?? null,
    };
}

const command = addWorkArgument(
    new Command('remove-item').description('Remove an item from a Work'),
)
    .option('--item <slug>', 'Slug of the item to remove')
    .option('--reason <text>', 'Why the item is removed');

export const removeItemCommand = addScriptOptions(command).action(
    async (reference: string | undefined, options: RemoveItemOptions) => {
        await runOnWork(
            {
                title: 'Remove Item from Work',
                reference,
                options,
                need: 'edit',
            },
            (context) => removeItem(context, options),
        );
    },
);
