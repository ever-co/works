import { Command } from 'commander';
import chalk from 'chalk';
import type { InboxItemDto } from '@ever-works/contracts';
import { oneLine, plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetTable } from '../fleet/fleet-output';
import { describeAnswer, loadMessage, messageAddress } from './messages';

interface OpenMessage {
    message: InboxItemDto;
    url: string;
}

async function openMessage(id: string): Promise<OpenMessage> {
    const message = await loadMessage(id);
    return { message, url: await messageAddress(id) };
}

function describeTask(message: InboxItemDto): string | null {
    const title = message.sourceMeta?.taskTitle;
    if (!title) {
        return message.taskId;
    }
    return `${oneLine(title)} (${message.taskId})`;
}

function printOptions(message: InboxItemDto): void {
    const options = message.options ?? [];
    if (options.length === 0) {
        return;
    }
    console.log(chalk.bold('\nAnswers to choose from'));
    const rows = options.map((option) => {
        let label = plainText(option.label);
        if (option.recommended) label = `${label} (recommended)`;
        return [option.id, label, oneLine(option.description ?? '', 100)];
    });
    console.log(fleetTable(rows));
}

function printHowToAnswer(message: InboxItemDto): void {
    if (message.status !== 'open') {
        return;
    }
    let answer = '"<your answer>"';
    if (message.options?.length) {
        answer = '--choose <answer>';
    }
    console.log(chalk.gray(`\nAnswer it with: works inbox reply ${message.id} ${answer}`));
}

function printMessage({ message, url }: OpenMessage): void {
    const facts = [
        ['Kind', message.kind],
        ['State', describeAnswer(message)],
        ['Since', new Date(message.createdAt).toLocaleString()],
    ];
    const task = describeTask(message);
    const source = message.sourceLabel ?? message.sourceMeta?.nodeName;
    if (source) facts.push(['From', plainText(source)]);
    if (task) facts.push(['Task', task]);
    if (message.sourceUrl) facts.push(['Original', plainText(message.sourceUrl)]);
    facts.push(['Address', url]);

    console.log(chalk.bold(plainText(message.title)));
    console.log(fleetTable(facts.map(([name, value]) => [chalk.gray(`${name}:`), value])));
    if (message.body) {
        console.log(`\n${plainText(message.body)}`);
    }
    printOptions(message);
    printHowToAnswer(message);
}

const command = new Command('show')
    .description('Open a message with the answers to choose from. It stays unread')
    .argument('<message>', 'Its id');

export const showCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => openMessage(id), printMessage);
    },
);
