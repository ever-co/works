import { readFileSync, statSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import chalk from 'chalk';
import { Command } from 'commander';
import {
    getApiService,
    type ImportItemsResponse,
    type ItemImportCheckResponse,
    type ItemImportRow,
} from '../../../services/api.service';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    missingOption,
    readCommandLine,
    requireSomeoneToConfirm,
    type Print,
    type ScriptOptions,
} from '../../../utils/script-command';
import { addWorkArgument, loadStep, runOnWork, type WorkContext } from '../open-work';
import {
    describeRows,
    readCheck,
    readFailures,
    type FileCheck,
    type RowRemark,
} from './import-check';
import { refuseSwitchedOff, unreadableRepository } from './switches';

interface ImportOptions extends ScriptOptions {
    file?: string;
    updateExisting?: boolean;
    check?: boolean;
}

const CONTENT_TYPES: Record<string, string> = {
    '.csv': 'text/csv',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** The API takes no bigger file. */
const LARGEST_FILE = 10 * 1024 * 1024;

function refuseFile(message: string): CommandRefusal {
    return missingOption('--file', `--file: ${message}`);
}

function readGiven(options: ImportOptions): File {
    const name = options.file?.trim();
    if (!name) {
        throw refuseFile('Name the CSV or Excel file to import');
    }
    const type = CONTENT_TYPES[extname(name).toLowerCase()];
    if (!type) {
        throw refuseFile('The file must end in .csv or .xlsx');
    }
    const path = resolve(name);
    const stats = statSync(path, { throwIfNoEntry: false });
    if (!stats?.isFile()) {
        throw refuseFile(`There is no file ${path}`);
    }
    if (stats.size > LARGEST_FILE) {
        throw refuseFile('The file is larger than 10 MB. Split it');
    }
    if (!options.check) {
        requireSomeoneToConfirm(options);
    }
    return new File([readFileSync(path)], basename(path), { type });
}

async function checkFile(workId: string, file: File): Promise<ItemImportCheckResponse> {
    const labels = {
        start: `Checking ${file.name}...`,
        done: `Checked ${file.name}`,
        failed: `Failed to check ${file.name}`,
    };
    const settings = await getApiService().getItemImportSettings(workId);
    if (settings.unavailable) {
        throw unreadableRepository('settings');
    }
    if (!settings.import_enabled) {
        await refuseSwitchedOff('import', workId);
    }
    return loadStep(labels, () => getApiService().checkItemImport(workId, file));
}

function printCheck(check: FileCheck, { updateExisting }: ImportOptions, print: Print): void {
    let existing = 'stay as they are; --update-existing changes them';
    if (updateExisting) {
        existing = 'will be updated; an empty cell takes the value away';
    }
    print(chalk.cyan(`\nRows: ${check.rows}`));
    print(chalk.white(`  New: ${check.new}`));
    print(
        chalk.white(`  Already in the Work or twice in the file: ${check.existing}`) +
            chalk.gray(` (${existing})`),
    );
    print(chalk.white(`  Refused: ${check.refused.length}`));
    if (check.unusedColumns.length > 0) {
        print(chalk.yellow(`\n⚠ Columns that are not read: ${check.unusedColumns.join(', ')}`));
    }
    if (check.warnings.length > 0) {
        print(chalk.yellow('\n⚠ Rows to look at:'));
        describeRows(check.warnings).forEach((line) => print(chalk.gray(`  ${line}`)));
    }
}

function refuseRows(what: string, refused: RowRemark[], rows: number, summary: object): void {
    if (refused.length === 0) {
        return;
    }
    const lines = [`${refused.length} of ${rows} rows ${what}.`, ...describeRows(refused)];
    throw new CommandRefusal('operation_failed', lines.join('\n  '), { ...summary });
}

/** The connection ended before the import did, which goes on at the other end. */
function isUnanswered(error: unknown): boolean {
    const { code, response } = error as { code?: string; response?: { status?: number } };
    const isTimeout = code === 'ECONNABORTED' || code === 'ETIMEDOUT';
    const isGatewayTimeout = response?.status === 504 || response?.status === 524;
    return isTimeout || isGatewayTimeout;
}

async function sendRows(
    workId: string,
    rows: ItemImportRow[],
    { updateExisting }: ImportOptions,
): Promise<ImportItemsResponse> {
    let strategy: 'skip' | 'update' = 'skip';
    if (updateExisting) {
        strategy = 'update';
    }
    const labels = {
        start: 'Importing the items...',
        done: 'Import finished',
        failed: 'Failed to import the items',
    };
    try {
        return await loadStep(labels, () =>
            getApiService().importItems(workId, { rows, duplicate_strategy: strategy }),
        );
    } catch (error) {
        if (!isUnanswered(error)) {
            throw error;
        }
        throw new CommandRefusal(
            'timeout',
            'The API did not answer in time. The import can still be running: look at the items ' +
                'of the Work and at its pull requests before you start it again.',
        );
    }
}

function printResult(result: ImportItemsResponse, print: Print): void {
    print(chalk.green(`\n✓ Created: ${result.created}`));
    print(chalk.white(`  Updated: ${result.updated}`));
    print(chalk.white(`  Left as they are: ${result.skipped}`));
    if (result.pr_url) {
        print(chalk.white('\nThe items wait in a pull request: ') + chalk.blue(result.pr_url));
    }
    if (result.pr_withheld_reason) {
        print(chalk.yellow(`\n⚠ ${result.pr_withheld_reason}`));
    }
}

function countRowsToWrite(check: FileCheck, { updateExisting }: ImportOptions): number {
    if (updateExisting) {
        return check.new + check.existing;
    }
    return check.new;
}

/** The person sees what is refused before the answer. A script gets it once, at the end. */
async function askToImport(
    check: FileCheck,
    options: ImportOptions,
    print: Print,
): Promise<boolean> {
    if (!options.yes && check.refused.length > 0) {
        print(chalk.yellow('\n⚠ Refused rows:'));
        describeRows(check.refused).forEach((line) => print(chalk.gray(`  ${line}`)));
    }
    print('');
    const count = countRowsToWrite(check, options);
    return confirmAction({ message: `Import ${count} row(s)?`, default: true }, options);
}

/** What every answer of the command says, and `--json` prints. */
interface Outcome {
    created: number;
    updated: number;
    skipped: number;
    refused: RowRemark[];
    pullRequest: string | null;
    /** Why the rows are on a branch without a pull request, for example a failed check. */
    pullRequestWithheld: string | null;
}

function readOutcome(
    check: FileCheck,
    rows: ItemImportRow[],
    result: ImportItemsResponse,
): Outcome {
    return {
        created: result.created,
        updated: result.updated,
        skipped: result.skipped,
        refused: [...check.refused, ...readFailures(rows, result)],
        pullRequest: result.pr_url ?? null,
        pullRequestWithheld: result.pr_withheld_reason ?? null,
    };
}

/** What the import did, or null when the person stops at the question. */
async function importRows(
    workId: string,
    rows: ItemImportRow[],
    check: FileCheck,
    options: ImportOptions,
    print: Print,
): Promise<Outcome | null> {
    if (countRowsToWrite(check, options) === 0) {
        if (check.refused.length === 0) {
            print(chalk.green('\n✓ Nothing to import: every item of the file is there already.'));
        }
        const nothing = { created: 0, updated: 0, skipped: check.existing, errors: [] };
        return readOutcome(check, rows, nothing);
    }
    const isConfirmed = await askToImport(check, options, print);
    if (!isConfirmed) {
        return null;
    }
    const result = await sendRows(workId, rows, options);
    printResult(result, print);
    return readOutcome(check, rows, result);
}

async function importFile(
    { work, print }: WorkContext,
    file: File,
    options: ImportOptions,
): Promise<object | null> {
    const answer = await checkFile(work.id, file);
    const check = readCheck(answer);
    if (check.rows === 0) {
        throw new CommandRefusal('operation_failed', `${file.name} has no rows below its header.`);
    }
    printCheck(check, options, print);

    const summary = { id: work.id, slug: work.slug, file: file.name, ...check };
    if (options.check) {
        refuseRows('would be refused', check.refused, check.rows, summary);
        return summary;
    }
    const outcome = await importRows(work.id, answer.validationResults, check, options, print);
    if (!outcome) {
        return null;
    }
    const report = { ...summary, ...outcome };
    refuseRows('were not imported', outcome.refused, check.rows, report);
    return report;
}

const command = addWorkArgument(
    new Command('import').description('Bring the items of a CSV or Excel file into a Work'),
)
    .option('--file <path>', 'CSV or Excel file with one item per row')
    .option('--update-existing', 'Change the items the Work has already, instead of leaving them')
    .option('--check', 'Only say what would happen, import nothing');

export const importItemsCommand = addScriptOptions(command).action(
    async (reference: string | undefined, options: ImportOptions) => {
        const file = readCommandLine(() => readGiven(options), options);
        await runOnWork(
            { title: 'Import items into a Work', reference, options, need: 'edit' },
            (context) => importFile(context, file, options),
        );
    },
);
