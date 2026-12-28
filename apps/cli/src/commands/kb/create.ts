import chalk from 'chalk';
import { Command } from 'commander';
import {
    KB_DOCUMENT_CLASSES,
    type CreateKbDocumentInput,
    type KbDocumentBodyDto,
    type KbDocumentClass,
} from '@ever-works/contracts';
import { getHttpClient } from '../../services/http-client';
import {
    addJsonOption,
    CommandRefusal,
    readCommandLine,
    refuseProblems,
    type OptionProblem,
    type ScriptOptions,
} from '../../utils/script-command';
import { runOnWork } from '../work/open-work';
import { checkChoice, checkFile, checkTitle, FILE_OPTION, readText } from './document-input';
import { findDocument, printDocument, saveDocument } from './documents';

interface CreateOptions extends ScriptOptions {
    title?: string;
    class?: string;
    file?: string;
}

interface NewDocument extends Omit<CreateKbDocumentInput, 'body'> {
    file: string;
}

function checkPath(path: string): OptionProblem[] {
    const option = '<path>';
    const [folder, ...rest] = path.split('/');
    const isInClassFolder = checkChoice(option, folder, KB_DOCUMENT_CLASSES).length === 0;
    if (!isInClassFolder || rest.length === 0) {
        const folders = KB_DOCUMENT_CLASSES.map((name) => `${name}/`).join(', ');
        return [{ option, message: `Start the path with one of: ${folders}` }];
    }
    if (!path.endsWith('.md')) {
        return [{ option, message: 'End the path in .md, for example brand/voice.md' }];
    }
    return [];
}

function checkMissing({ title, file }: CreateOptions): OptionProblem[] {
    const missing: OptionProblem[] = [];
    if (title === undefined) {
        missing.push({ option: '--title', message: 'Give the document a title' });
    }
    if (file === undefined) {
        const message = 'Name the file with the text, or - to read it from standard input';
        missing.push({ option: '--file', message });
    }
    return missing;
}

function readGiven(path: string, options: CreateOptions): NewDocument {
    const { title = '', file = '' } = options;
    const documentClass = options.class ?? path.split('/')[0];
    refuseProblems([
        ...checkPath(path),
        ...checkMissing(options),
        ...checkTitle(options.title),
        ...checkChoice('--class', options.class, KB_DOCUMENT_CLASSES),
        ...checkFile(options.file),
    ]);
    return { path, title: title.trim(), class: documentClass as KbDocumentClass, file };
}

/** The API would save the text at the next free path instead, one more copy with every run. */
async function refuseTakenPath(workId: string, path: string): Promise<void> {
    const existing = await findDocument(workId, path);
    if (!existing) {
        return;
    }
    throw new CommandRefusal(
        'operation_failed',
        `There is a document at ${path} already. Change it with "works kb update".`,
        { id: existing.id, path },
    );
}

async function createDocument(
    workId: string,
    { file, ...document }: NewDocument,
): Promise<KbDocumentBodyDto> {
    const body = await readText(file);
    await refuseTakenPath(workId, document.path);
    const input: CreateKbDocumentInput = { ...document, body };
    return saveDocument(() =>
        getHttpClient().post<KbDocumentBodyDto>(`/works/${workId}/kb/documents`, input),
    );
}

const command = new Command('create')
    .description('Write a new Knowledge Base document')
    .argument('<work>', 'Short name or id of the Work')
    .argument('<path>', 'Path of the document, for example brand/voice.md')
    .option('--title <title>', 'Title of the document')
    .option('--file <path>', FILE_OPTION)
    .option('--class <class>', 'Class of the document; the first folder of the path otherwise');

export const createCommand = addJsonOption(command).action(
    async (reference: string, path: string, options: CreateOptions) => {
        const given = readCommandLine(() => readGiven(path.trim(), options), options);
        await runOnWork(
            { title: 'New Knowledge Base document', reference, options, need: 'edit' },
            async ({ work, print }) => {
                const saved = await createDocument(work.id, given);
                print(chalk.green(`\n✓ Created ${saved.path}`));
                printDocument(saved, print);
                return saved;
            },
        );
    },
);
