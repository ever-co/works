import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { getApiService, type SubmitItemDto } from '../../services/api.service';
import {
    addUnattendedOptions,
    asksNothing,
    checkOption,
    CommandRefusal,
    confirmAction,
    readCommandLine,
    reasonOf,
    refuseProblems,
    type OptionProblem,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import {
    buildItem,
    checkItemText,
    ITEM_FIELDS,
    itemFieldsOf,
    kindProblems,
    priceProblems,
    type ItemField,
    type ItemTexts,
} from './item-fields';
import { readItemFile, refuseItemsOfAnotherKind } from './item-file';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';

interface SubmitItemOptions extends ScriptOptions {
    url?: string;
    name?: string;
    description?: string;
    category?: string;
    price?: string;
    tags?: string;
    brand?: string;
    brandLogoUrl?: string;
    images?: string;
    featured?: boolean;
    file?: string;
    replaceExisting?: boolean;
}

interface GivenItems {
    /** The items of `--file`, complete and checked. */
    list?: SubmitItemDto[];
    /** What the options say about one item. */
    texts: ItemTexts;
}

function readTexts(options: SubmitItemOptions): ItemTexts {
    const given: ItemTexts = {
        source_url: options.url,
        name: options.name,
        description: options.description,
        category: options.category,
        price: options.price,
        tags: options.tags,
        brand: options.brand,
        brand_logo_url: options.brandLogoUrl,
        images: options.images,
    };
    const texts: ItemTexts = {};
    for (const { key } of ITEM_FIELDS) {
        const text = given[key];
        if (text !== undefined) {
            texts[key] = text.trim();
        }
    }
    return texts;
}

function readGiven(options: SubmitItemOptions): GivenItems {
    const texts = readTexts(options);
    if (options.file === undefined) {
        const problems = ITEM_FIELDS.flatMap((field) =>
            checkOption(field.option, texts[field.key], (text) => checkItemText(field, text)),
        );
        refuseProblems(problems);
        return { texts };
    }

    const isItemGiven = Object.keys(texts).length > 0 || options.featured !== undefined;
    if (isItemGiven) {
        const message = 'Give a file or the options of one item, not both';
        refuseProblems([{ option: '--file', message }]);
    }
    return { list: readItemFile(options.file), texts };
}

function findMissing(texts: ItemTexts): OptionProblem[] {
    return ITEM_FIELDS.filter((field) => field.isRequired && texts[field.key] === undefined).map(
        ({ option, label }) => ({ option, message: `${label} is required` }),
    );
}

async function askForItem(
    texts: ItemTexts,
    options: SubmitItemOptions,
    kind: string | undefined,
): Promise<SubmitItemDto> {
    const isOpen = (field: ItemField) => {
        const text = texts[field.key];
        const isMissing = field.isRequired && text === '';
        return text === undefined || isMissing;
    };
    const openFields = itemFieldsOf(kind).filter(isOpen);
    const { featured, ...answers } = await inquirer.prompt([
        ...openFields.map((field) => ({
            type: 'input' as const,
            name: field.key,
            message: field.question,
            validate: (text: string) => checkItemText(field, text),
        })),
        {
            type: 'confirm' as const,
            name: 'featured',
            message: 'Mark as featured?',
            default: false,
            when: options.featured === undefined,
        },
    ]);

    const all: ItemTexts = { ...texts };
    for (const { key } of openFields) {
        // Enter at an optional question leaves the field out.
        all[key] = answers[key]?.trim() || undefined;
    }
    return buildItem(all, options.featured ?? featured);
}

async function readItem(
    texts: ItemTexts,
    options: SubmitItemOptions,
    kind: string | undefined,
): Promise<SubmitItemDto> {
    if (!asksNothing(options)) {
        refuseProblems(priceProblems(texts, kind));
        return askForItem(texts, options, kind);
    }
    refuseProblems([...findMissing(texts), ...kindProblems(texts, kind)]);
    return buildItem(texts, options.featured);
}

function printItem(item: SubmitItemDto, print: Print): void {
    const lines: [string, string | null | undefined][] = [
        ['URL:', item.source_url],
        ['Name:', item.name],
        ['Description:', item.description],
        ['Category:', item.category],
        ['Price:', item.price],
        ['Tags:', item.tags?.join(', ')],
        ['Brand:', item.brand],
        ['Brand Logo:', item.brand_logo_url],
        ['Images:', item.images?.join(', ')],
    ];
    for (const [label, text] of lines) {
        if (text) {
            print(chalk.gray(label), chalk.white(text));
        }
    }
    let featured = 'No';
    if (item.featured) {
        featured = 'Yes';
    }
    print(chalk.gray('Featured:'), chalk.white(featured));
}

interface SentItem {
    item: string | null;
    name: string;
    status: string;
    message: string | null;
}

async function sendItem(
    workId: string,
    item: SubmitItemDto,
    options: SubmitItemOptions,
    label: string,
): Promise<SentItem> {
    const response = await runStep(
        {
            start: `Submitting ${label}...`,
            done: `Submitted ${label}`,
            failed: `Failed to submit ${label}`,
        },
        () =>
            getApiService().submitItem(workId, {
                ...item,
                pay_and_publish_now: true,
                replace_existing: options.replaceExisting,
            }),
    );
    ensureDone(response);
    return {
        item: response.slug ?? null,
        name: response.item_name ?? item.name,
        status: response.status,
        message: response.message ?? null,
    };
}

async function submitOne(
    { work, print }: WorkContext,
    texts: ItemTexts,
    options: SubmitItemOptions,
): Promise<object | null> {
    const item = await readItem(texts, options, work.kind);

    print('');
    print(chalk.gray('Work:'), chalk.white(work.slug));
    printItem(item, print);
    const question = { message: 'Submit this item?', default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const sent = await sendItem(work.id, item, options, 'the item');
    print(chalk.gray('Status:'), chalk.white(sent.status));
    if (sent.message) {
        print(chalk.gray('Message:'), chalk.white(sent.message));
    }
    print(chalk.cyan('\nItem Details:'));
    print(chalk.gray('Slug:'), chalk.white(sent.item));
    print(chalk.gray('Name:'), chalk.white(sent.name));
    return { id: work.id, slug: work.slug, ...sent };
}

/** One after the other, and one that is refused does not keep the rest away. */
async function sendAll(workId: string, items: SubmitItemDto[], options: SubmitItemOptions) {
    const results: SentItem[] = [];
    for (const [index, item] of items.entries()) {
        const label = `${item.name} (${index + 1} of ${items.length})`;
        try {
            results.push(await sendItem(workId, item, options, label));
        } catch (error) {
            const { name } = item;
            results.push({ item: null, name, status: 'error', message: reasonOf(error) });
        }
    }
    return results;
}

async function submitList(
    { work, print }: WorkContext,
    items: SubmitItemDto[],
    options: SubmitItemOptions,
): Promise<object | null> {
    refuseItemsOfAnotherKind(items, work.kind);
    print('');
    print(chalk.gray('Work:'), chalk.white(work.slug));
    print(chalk.gray('Items:'), chalk.white(items.map((item) => item.name).join(', ')));
    const question = { message: `Submit ${items.length} item(s)?`, default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const results = await sendAll(work.id, items, options);
    const failed = results.filter((result) => result.status === 'error');
    const summary = {
        id: work.id,
        slug: work.slug,
        submitted: results.length - failed.length,
        failed: failed.length,
        items: results,
    };
    if (failed.length > 0) {
        const reasons = failed.map(({ name, message }) => `${name}: ${message}`).join('\n  ');
        throw new CommandRefusal(
            'operation_failed',
            `${failed.length} of ${results.length} items were not submitted.\n  ${reasons}`,
            summary,
        );
    }
    print(chalk.green(`\n✓ ${summary.submitted} item(s) submitted.`));
    return summary;
}

const command = addWorkArgument(new Command('submit-item').description('Submit an item to a Work'))
    .option('--url <url>', 'Address of the item; a post, page or article can do without')
    .option('--name <name>', 'Name of the item')
    .option('--description <text>', 'What the item is')
    .option('--category <name>', 'Category of the item')
    .option('--price <text>', 'Price of a product as the store shows it, for example "$24.00"')
    .option('--tags <list>', 'Tags, separated by commas')
    .option('--brand <name>', 'Brand of the item')
    .option('--brand-logo-url <url>', 'Address of the logo of the brand')
    .option('--images <list>', 'Addresses of images, separated by commas')
    .option('--featured', 'Mark the item as featured')
    .option('--file <path>', 'JSON list of items to submit instead of one item')
    .option(
        '--replace-existing',
        'write over the item that already has this slug, instead of adding a second one; tags, brand and images you leave out stay as they are',
    );

export const submitItemCommand = addUnattendedOptions(command).action(
    async (reference: string | undefined, options: SubmitItemOptions) => {
        const given = readCommandLine(() => readGiven(options), options);
        await runOnWork(
            { title: 'Submit Item to Work', reference, options, need: 'edit' },
            (context) => {
                if (given.list) {
                    return submitList(context, given.list, options);
                }
                return submitOne(context, given.texts, options);
            },
        );
    },
);
