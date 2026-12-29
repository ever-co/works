import chalk from 'chalk';
import { Command } from 'commander';
import type { ItemData } from '@ever-works/contracts';
import { slugifyText } from '@ever-works/plugin/names';
import { getApiService } from '../../../services/api.service';
import {
    addJsonOption,
    readCommandLine,
    type Print,
    type ScriptOptions,
} from '../../../utils/script-command';
import { readLimit } from '../command-line-values';
import { addWorkArgument, loadStep, runOnWork } from '../open-work';
import { unreadableRepository } from './switches';

interface ListOptions extends ScriptOptions {
    search?: string;
    category?: string;
    limit: string;
    all?: boolean;
}

function categoriesOf({ category }: ItemData): string[] {
    if (!category) {
        return [];
    }
    if (typeof category === 'string') {
        return [category];
    }
    return [...category];
}

function comparable(category: string): string {
    return category
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, '-');
}

/** The id that is made from the name of a category, or null when no letter of it fits into one. */
function idOf(category: string): string | null {
    return comparable(slugifyText(category)) || null;
}

/**
 * An item can hold the name of its category or the id: "Food & Drink" and "food-drink" are one.
 * Two names are not compared by their ids, because "C#" and "C++" have the same.
 */
function isSameCategory(own: string, wanted: string): boolean {
    const ownName = comparable(own);
    const wantedName = comparable(wanted);
    const isSameName = ownName === wantedName;
    const isOneTheIdOfTheOther = ownName === idOf(wanted) || wantedName === idOf(own);
    return isSameName || isOneTheIdOfTheOther;
}

function hasText(item: ItemData, text: string): boolean {
    const texts = [item.name, item.slug, item.description];
    return texts.some((value) => value?.toLowerCase().includes(text));
}

function findItems(items: ItemData[], { search, category }: ListOptions): ItemData[] {
    let found = items;
    if (search !== undefined) {
        const text = search.trim().toLowerCase();
        found = found.filter((item) => hasText(item, text));
    }
    if (category !== undefined) {
        found = found.filter((item) =>
            categoriesOf(item).some((own) => isSameCategory(own, category)),
        );
    }
    return found;
}

async function loadItems(workId: string): Promise<ItemData[]> {
    const { items, unavailable } = await loadStep(
        {
            start: 'Loading the items...',
            done: 'Items loaded',
            failed: 'Failed to load the items',
        },
        () => getApiService().getWorkItems(workId),
    );
    if (unavailable) {
        throw unreadableRepository('items');
    }
    return items ?? [];
}

function printItem(item: ItemData, position: number, print: Print): void {
    print(chalk.white(`${position}. ${item.name}`));
    print(chalk.gray(`   Slug: ${item.slug}`));
    const categories = categoriesOf(item);
    if (categories.length > 0) {
        print(chalk.gray(`   Category: ${categories.join(', ')}`));
    }
    if (item.source_url) {
        print(chalk.blue(`   URL: ${item.source_url}`));
    }
    print('');
}

function printNothingFound(items: ItemData[], options: ListOptions, print: Print): void {
    if (items.length === 0) {
        print(chalk.yellow('\n⚠ This Work has no items yet.'));
        print(chalk.gray('Add one with: works work submit-item'));
        return;
    }
    print(chalk.yellow(`\n⚠ None of the ${items.length} items matches.`));
    if (options.category !== undefined) {
        const categories = [...new Set(items.flatMap(categoriesOf))].sort();
        print(chalk.gray(`Categories: ${categories.join(', ')}`));
    }
}

function printItems(shown: ItemData[], total: number, print: Print): void {
    print('');
    shown.forEach((item, index) => printItem(item, index + 1, print));
    if (shown.length === total) {
        print(chalk.cyan(`Total: ${total} items`));
        return;
    }
    print(
        chalk.cyan(`Total: ${total} items`) + chalk.gray(` (the first ${shown.length} are shown)`),
    );
    print(chalk.gray('Add --all to see every item, or --search and --category to find one.'));
}

const command = addWorkArgument(new Command('list').description('List the items of a Work'))
    .option('--search <text>', 'Only the items with this text in name, short name or description')
    .option('--category <name>', 'Only the items of this category')
    .option('--limit <limit>', 'Limit number of results', '20')
    .option('--all', 'Every item, whatever the limit');

export const listItemsCommand = addJsonOption(command).action(
    async (reference: string | undefined, options: ListOptions) => {
        const limit = readCommandLine(() => readLimit(options.limit), options);
        await runOnWork(
            { title: 'Items of a Work', reference, options, need: 'read' },
            async ({ work, print }) => {
                const items = await loadItems(work.id);
                const found = findItems(items, options);
                let shown = found;
                if (!options.all) {
                    shown = found.slice(0, limit);
                }
                if (found.length === 0) {
                    printNothingFound(items, options, print);
                } else {
                    printItems(shown, found.length, print);
                }
                return { id: work.id, slug: work.slug, total: found.length, items: shown };
            },
        );
    },
);
