import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { CommandRefusal, type OptionProblem } from '../../utils/script-command';

const LONGEST_TITLE = 255;

/** What `--file` is given when the text comes from another command. */
const STANDARD_INPUT = '-';

export const FILE_OPTION = 'Markdown file with the text, or - to read it from standard input';

export function checkTitle(title: string | undefined): OptionProblem[] {
    if (title === undefined) {
        return [];
    }
    const length = title.trim().length;
    const isUsable = length > 0 && length <= LONGEST_TITLE;
    if (isUsable) {
        return [];
    }
    return [{ option: '--title', message: `Give a title of 1 to ${LONGEST_TITLE} characters` }];
}

export function checkChoice(
    option: string,
    value: string | undefined,
    choices: readonly string[],
): OptionProblem[] {
    const isUsable = value === undefined || choices.includes(value);
    if (isUsable) {
        return [];
    }
    return [{ option, message: `Choose one of: ${choices.join(', ')}` }];
}

export function checkFile(file: string | undefined): OptionProblem[] {
    const isNamed = file !== undefined && file !== STANDARD_INPUT;
    if (!isNamed) {
        return [];
    }
    const path = resolve(file);
    if (statSync(path, { throwIfNoEntry: false })?.isFile()) {
        return [];
    }
    return [{ option: '--file', message: `There is no file ${path}` }];
}

async function readContent(file: string): Promise<string> {
    if (file === STANDARD_INPUT) {
        return text(process.stdin);
    }
    return readFileSync(resolve(file), 'utf8');
}

/** The text to save. An empty one is refused: the command that should write it has failed. */
export async function readText(file: string): Promise<string> {
    const content = await readContent(file);
    const body = content.replace(/^\uFEFF/, '');
    if (body.trim() === '') {
        throw new CommandRefusal('invalid', '--file: The text is empty. Nothing was saved', {
            option: '--file',
        });
    }
    return body;
}
