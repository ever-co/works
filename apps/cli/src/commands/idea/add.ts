import { Command } from 'commander';
import chalk from 'chalk';
import { webAddress } from '../../services/web-address';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { readText } from '../../utils/text-option';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveWorkId } from '../work/works';
import type { Idea } from './ideas';

interface AddOptions extends ScriptOptions {
    title?: string;
    file?: string;
    into?: string;
}

interface AddedIdea extends Idea {
    url: string;
}

async function addIdea(text: string | undefined, options: AddOptions): Promise<AddedIdea> {
    const description = readText(text, options.file, '[text]');
    if (!description?.trim()) {
        throw new CommandRefusal('invalid', 'Write your Idea after the command, in quotes.', {
            option: '[text]',
        });
    }
    let targetWorkId: string | undefined;
    if (options.into) {
        targetWorkId = await resolveWorkId(options.into);
    }
    const idea = await fleetRequest<Idea>({
        method: 'POST',
        path: '/me/work-proposals',
        body: { description, title: options.title, targetWorkId },
    });
    return { ...idea, url: await webAddress(`/ideas/${idea.id}`) };
}

function printAdded(idea: AddedIdea): void {
    console.log(chalk.green(`✓ The Idea "${plainText(idea.title)}" is saved.`));
    console.log(idea.url);
    console.log(chalk.gray(`Build it with: works idea build ${idea.id}`));
}

const command = new Command('add')
    .description('Write down an Idea')
    .argument('[text]', 'What it is, in quotes')
    .option('--file <path>', 'Take the text from a file')
    .option('--title <title>', 'Its title (default: made from the text)')
    .option('--into <work>', 'The Work it should improve: its short name or id');

export const addCommand = addJsonOption(command).action(
    async (text: string | undefined, options: AddOptions) => {
        await runPlatformCommand(options, () => addIdea(text, options), printAdded);
    },
);
