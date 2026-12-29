import chalk from 'chalk';
import { Command } from 'commander';
import {
    KB_BASE_CONTENT_HASH_HEADER,
    KB_DOCUMENT_CLASSES,
    KB_DOCUMENT_STATUSES,
    type KbDocumentBodyDto,
    type KbDocumentClass,
    type KbDocumentStatus,
    type UpdateKbDocumentInput,
} from '@ever-works/contracts';
import { getHttpClient } from '../../services/http-client';
import {
    addJsonOption,
    CommandRefusal,
    readCommandLine,
    reasonOf,
    refuseProblems,
    type OptionProblem,
    type ScriptOptions,
} from '../../utils/script-command';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';
import { runOnWork } from '../work/open-work';
import { checkChoice, checkFile, checkTitle, FILE_OPTION, readText } from './document-input';
import { documentAddress, loadDocument, printDocument, saveDocument } from './documents';

interface UpdateOptions extends ScriptOptions {
    title?: string;
    class?: string;
    status?: string;
    file?: string;
    basedOn?: string;
}

const FINGERPRINT = /^[0-9a-f]{64}$/i;

function checkDocument(idOrPath: string): OptionProblem[] {
    const isPath = idOrPath.includes('/') || idOrPath.endsWith('.md');
    if (isPath || FLEET_CLI_UUID.test(idOrPath)) {
        return [];
    }
    const message = 'Give the id or the whole path, for example brand/voice.md';
    return [{ option: '<document>', message }];
}

function checkSomethingGiven({ title, status, file, ...others }: UpdateOptions): OptionProblem[] {
    const given = [title, status, file, others.class];
    if (given.some((value) => value !== undefined)) {
        return [];
    }
    const message = 'Say what to change with --file, --title, --class or --status';
    return [{ option: '--file', message }];
}

function checkBasedOn({ basedOn }: UpdateOptions): OptionProblem[] {
    const isUsable = basedOn === undefined || FINGERPRINT.test(basedOn);
    if (isUsable) {
        return [];
    }
    const message = 'Give the "contentHash" that --json printed for the text you worked on';
    return [{ option: '--based-on', message }];
}

function checkGiven(idOrPath: string, options: UpdateOptions): void {
    refuseProblems([
        ...checkDocument(idOrPath),
        ...checkSomethingGiven(options),
        ...checkTitle(options.title),
        ...checkChoice('--class', options.class, KB_DOCUMENT_CLASSES),
        ...checkChoice('--status', options.status, KB_DOCUMENT_STATUSES),
        ...checkFile(options.file),
        ...checkBasedOn(options),
    ]);
}

/** Only what was given: the API leaves everything else as it is. */
async function readChanges(options: UpdateOptions): Promise<UpdateKbDocumentInput> {
    const changes: UpdateKbDocumentInput = {};
    if (options.title !== undefined) {
        changes.title = options.title.trim();
    }
    if (options.class !== undefined) {
        changes.class = options.class as KbDocumentClass;
    }
    if (options.status !== undefined) {
        changes.status = options.status as KbDocumentStatus;
    }
    if (options.file !== undefined) {
        changes.body = await readText(options.file);
    }
    return changes;
}

/** The text the change is made on. The API saves nothing when the document has another one by then. */
function readBase(
    changes: UpdateKbDocumentInput,
    document: KbDocumentBodyDto,
    { basedOn }: UpdateOptions,
): string | undefined {
    if (basedOn !== undefined) {
        return basedOn;
    }
    if (changes.body === undefined) {
        return undefined;
    }
    return document.contentHash;
}

function headersFor(base: string | undefined): Record<string, string> {
    if (base === undefined) {
        return {};
    }
    return { [KB_BASE_CONTENT_HASH_HEADER]: base };
}

/** The API says that somebody else changed the text. What to do next is added here. */
function explainConflict(error: unknown): unknown {
    const { response } = error as { response?: { status?: number; data?: { code?: string } } };
    const isConflict = response?.data?.code === 'KbContentConflict';
    if (!isConflict) {
        return error;
    }
    return new CommandRefusal(
        'operation_failed',
        `${reasonOf(error)} Nothing was saved. Read the newest text with "works kb get --json", ` +
            'put your change into it, and give its "contentHash" to --based-on.',
        { ...response?.data },
    );
}

async function updateDocument(
    workId: string,
    idOrPath: string,
    options: UpdateOptions,
): Promise<KbDocumentBodyDto> {
    const changes = await readChanges(options);
    const document = await loadDocument(workId, idOrPath);
    const headers = headersFor(readBase(changes, document, options));
    const address = documentAddress(workId, document.id);
    try {
        return await saveDocument(() =>
            getHttpClient().patch<KbDocumentBodyDto>(address, changes, { headers }),
        );
    } catch (error) {
        throw explainConflict(error);
    }
}

const command = new Command('update')
    .description('Change a Knowledge Base document: its text, title, class or status')
    .argument('<work>', 'Short name or id of the Work')
    .argument('<document>', 'Id or path of the document, for example brand/voice.md')
    .option('--file <path>', FILE_OPTION)
    .option('--title <title>', 'New title')
    .option('--class <class>', `New class: ${KB_DOCUMENT_CLASSES.join(', ')}`)
    .option('--status <status>', `New status: ${KB_DOCUMENT_STATUSES.join(', ')}`)
    .option(
        '--based-on <contentHash>',
        'Save only when the document still has this text; --json prints the value',
    );

export const updateCommand = addJsonOption(command).action(
    async (reference: string, idOrPath: string, options: UpdateOptions) => {
        const document = idOrPath.trim();
        readCommandLine(() => checkGiven(document, options), options);
        await runOnWork(
            { title: 'Change a Knowledge Base document', reference, options, need: 'edit' },
            async ({ work, print }) => {
                const saved = await updateDocument(work.id, document, options);
                print(chalk.green(`\n✓ Saved ${saved.path}`));
                printDocument(saved, print);
                return saved;
            },
        );
    },
);
