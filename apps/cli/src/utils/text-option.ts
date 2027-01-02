import { readFileSync } from 'node:fs';
import { CommandRefusal } from './script-command';

/** Text typed after an option, or the content of a file. */
export function readText(
    text: string | undefined,
    file: string | undefined,
    option: string,
): string | undefined {
    if (file === undefined) {
        return text;
    }
    if (text !== undefined) {
        throw new CommandRefusal('invalid', `Use ${option} or --file, not both.`, {
            option: '--file',
        });
    }
    try {
        return readFileSync(file, 'utf8');
    } catch {
        throw new CommandRefusal('invalid', `Cannot read the file ${file}.`, { option: '--file' });
    }
}
