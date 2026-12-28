import { Command } from 'commander';
import chalk from 'chalk';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, missingOption, type ScriptOptions } from '../../utils/script-command';
import { readText } from '../../utils/text-option';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveTaskId } from './tasks';

interface CommentOptions extends ScriptOptions {
    file?: string;
}

async function postComment(
    reference: string,
    text: string | undefined,
    options: CommentOptions,
): Promise<object> {
    const body = readText(text, options.file, '<text>')?.trim();
    if (!body) {
        throw missingOption(
            '<text>',
            'Write the comment after the Task, or name a file with --file.',
        );
    }
    const id = await resolveTaskId(reference);
    return fleetRequest<object>({ method: 'POST', path: `/tasks/${id}/chat`, body: { body } });
}

const command = new Command('comment')
    .description('Write on a Task. Naming an Agent with @ asks it for an answer')
    .argument('<task>', 'Its number, like T-12, or its id')
    .argument('[text]', 'What to write, in quotes')
    .option('--file <path>', 'Take the text from this file');

export const commentCommand = addJsonOption(command).action(
    async (reference: string, text: string | undefined, options: CommentOptions) => {
        await runPlatformCommand(
            options,
            () => postComment(reference, text, options),
            () => console.log(chalk.green('✓ Your comment is on the Task.')),
        );
    },
);
