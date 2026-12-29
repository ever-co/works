import { existsSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import chalk from 'chalk';
import { Command } from 'commander';
import { getApiService, type ItemFileFormat } from '../../../services/api.service';
import {
    addJsonOption,
    CommandRefusal,
    readCommandLine,
    refuseProblems,
    type OptionProblem,
    type ScriptOptions,
} from '../../../utils/script-command';
import { addWorkArgument, loadStep, runOnWork } from '../open-work';
import { refuseSwitchedOff, unreadableRepository } from './switches';

interface ExportOptions extends ScriptOptions {
    output?: string;
    format?: string;
    force?: boolean;
}

interface ExportTarget {
    format: ItemFileFormat;
    /** Null when the items go to standard output. */
    file: string | null;
}

function readFile({ output }: ExportOptions): string | null {
    const name = output?.trim();
    const isStandardOutput = !name || name === '-';
    if (isStandardOutput) {
        return null;
    }
    return resolve(name);
}

function isFileFormat(text: string): text is ItemFileFormat {
    return text === 'csv' || text === 'xlsx';
}

/** The format that is asked for, else the one the name of the file ends with. */
function readFormat(options: ExportOptions, file: string | null): ItemFileFormat {
    const asked = options.format?.trim().toLowerCase();
    if (asked !== undefined) {
        if (!isFileFormat(asked)) {
            throw new CommandRefusal('invalid', '--format: Choose csv or xlsx', {
                option: '--format',
            });
        }
        return asked;
    }
    const isExcelFile = file !== null && extname(file).toLowerCase() === '.xlsx';
    if (isExcelFile) {
        return 'xlsx';
    }
    return 'csv';
}

function checkFile(file: string, isForced: boolean): OptionProblem[] {
    const option = '--output';
    const folder = dirname(file);
    if (!existsSync(folder)) {
        return [{ option, message: `There is no folder ${folder}` }];
    }
    if (!existsSync(file)) {
        return [];
    }
    if (!statSync(file).isFile()) {
        return [{ option, message: `${file} is not a file` }];
    }
    if (isForced) {
        return [];
    }
    const message = `${file} exists already. Choose another name, or write over it with --force`;
    return [{ option, message }];
}

function checkStandardOutput(format: ItemFileFormat, isJson: boolean): OptionProblem[] {
    if (isJson) {
        const message = 'Name the file: with --json the items cannot go to standard output';
        return [{ option: '--output', message }];
    }
    const isUnreadable = format === 'xlsx' && Boolean(process.stdout.isTTY);
    if (isUnreadable) {
        const message = 'Name the file, for example items.xlsx: a terminal cannot show it';
        return [{ option: '--output', message }];
    }
    return [];
}

function readTarget(options: ExportOptions): ExportTarget {
    const file = readFile(options);
    const format = readFormat(options, file);
    if (file === null) {
        refuseProblems(checkStandardOutput(format, Boolean(options.json)));
    } else {
        refuseProblems(checkFile(file, Boolean(options.force)));
    }
    return { format, file };
}

async function download(workId: string, format: ItemFileFormat): Promise<Buffer> {
    const labels = {
        start: 'Exporting the items...',
        done: 'Items exported',
        failed: 'Failed to export the items',
    };
    const settings = await getApiService().getItemExportSettings(workId);
    if (settings.unavailable) {
        throw unreadableRepository('settings');
    }
    if (!settings.export_enabled) {
        await refuseSwitchedOff('export', workId);
    }
    return loadStep(labels, () => getApiService().exportItems(workId, format));
}

function save(file: string, data: Buffer, isForced: boolean): void {
    let flag = 'wx';
    if (isForced) {
        flag = 'w';
    }
    writeFileSync(file, data, { flag });
}

const command = addWorkArgument(
    new Command('export').description('Write the items of a Work to a CSV or Excel file'),
)
    .option('-o, --output <file>', 'File to write; without it the items go to standard output')
    .option('--format <format>', 'csv or xlsx; the ending of the file decides otherwise')
    .option('--force', 'Write over a file that exists');

export const exportItemsCommand = addJsonOption(command).action(
    async (reference: string | undefined, options: ExportOptions) => {
        const { format, file } = readCommandLine(() => readTarget(options), options);
        const isOutputTaken = file === null;
        await runOnWork(
            {
                title: 'Export the items of a Work',
                reference,
                options,
                need: 'read',
                // The list to pick from would stand in front of the items.
                isNameRequired: isOutputTaken,
                isOutputTaken,
            },
            async ({ work, print }) => {
                const data = await download(work.id, format);
                if (file === null) {
                    process.stdout.write(data);
                } else {
                    save(file, data, Boolean(options.force));
                    print(chalk.green(`\n✓ Items written to ${file}`));
                }
                return { id: work.id, slug: work.slug, format, file, bytes: data.length };
            },
        );
    },
);
