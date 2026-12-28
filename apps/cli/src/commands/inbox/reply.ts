import { Command } from 'commander';
import chalk from 'chalk';
import type { InboxItemDto, InboxItemOption } from '@ever-works/contracts';
import { oneLine } from '../../utils/plain-text';
import { refusedStatus, runPlatformCommand, toRefusal } from '../../utils/platform-command';
import {
    addJsonOption,
    CommandRefusal,
    confirmAction,
    type ScriptOptions,
} from '../../utils/script-command';
import { canAsk } from '../../utils/terminal';
import { readText } from '../../utils/text-option';
import { changeMessage, describeAnswer, loadMessage, messageAddress } from './messages';

interface ReplyOptions extends ScriptOptions {
    choose?: string;
    file?: string;
}

interface Answer {
    text?: string;
    option?: InboxItemOption;
}

interface ReplyOutcome {
    item: InboxItemDto;
    /** What the answer did: `already-decided` means somebody was first. */
    routed: string;
    /** The run that works on with the answer. */
    runId?: string;
    /** What happened to the work behind the message. */
    restart?: 'injected' | 'resumed' | 'queued' | 'failed' | 'none';
}

function findOption(message: InboxItemDto, choice: string): InboxItemOption {
    const wanted = choice.trim().toLowerCase();
    const options = message.options ?? [];
    const found = options.find(
        ({ id, label }) => id.toLowerCase() === wanted || label.toLowerCase() === wanted,
    );
    if (found) {
        return found;
    }
    let hint = 'This message has no answers to choose from. Write one instead.';
    if (options.length > 0) {
        const ids = options.map(({ id }) => id);
        hint = `"${choice}" is not an answer of this message. Choose one of ${ids.join(', ')}.`;
    }
    throw new CommandRefusal('invalid', hint, { option: '--choose' });
}

function readAnswer(
    message: InboxItemDto,
    typed: string | undefined,
    options: ReplyOptions,
): Answer {
    const answer: Answer = { text: readText(typed, options.file, '[text]')?.trim() };
    if (options.choose !== undefined) {
        answer.option = findOption(message, options.choose);
    }
    const isEmpty = !answer.text && !answer.option;
    const hasToChoose = message.kind === 'approval' && !answer.option;
    if (isEmpty || hasToChoose) {
        const ids = (message.options ?? []).map(({ id }) => id);
        let hint = 'Write your answer after the id.';
        if (ids.length > 0) {
            hint = `Write your answer after the id, or choose one with --choose: ${ids.join(', ')}.`;
        }
        if (hasToChoose) {
            hint = `Choose the answer with --choose: ${ids.join(', ')}.`;
        }
        throw new CommandRefusal('invalid', hint, { option: '--choose' });
    }
    // A session takes the choice alone, so the text would be lost without a word.
    const isTooMuch = message.sourceType === 'fleet-session' && answer.text && answer.option;
    if (isTooMuch) {
        throw new CommandRefusal(
            'invalid',
            'A session takes one answer: write a text or use --choose, not both.',
            { option: '--choose' },
        );
    }
    return answer;
}

function refuseAnswered(message: InboxItemDto): never {
    const refusal = new CommandRefusal(
        'operation_failed',
        `This message is already ${describeAnswer(message)}. Your answer was not sent.`,
        { item: message },
    );
    throw toRefusal(refusal);
}

/**
 * An approval lets work go out and an escalation hands it back, so a person at the terminal
 * says yes to the exact answer. A script or an agent that runs this command cannot.
 */
async function askPerson(
    message: InboxItemDto,
    answer: Answer,
    options: ReplyOptions,
): Promise<boolean> {
    const isDecision = message.kind === 'approval' || message.kind === 'escalation';
    if (!isDecision) {
        return true;
    }
    if (!canAsk(Boolean(options.json))) {
        const refusal = new CommandRefusal(
            'confirmation_required',
            'Only a person at a terminal can answer this one.',
            { kind: message.kind },
        );
        throw toRefusal(refusal, `Open it at ${await messageAddress(message.id)}`);
    }
    const words = [answer.option?.label, answer.text].filter(Boolean).join(': ');
    const question = `Answer "${oneLine(words, 200)}" to "${oneLine(message.title)}"?`;
    return confirmAction({ message: question, default: false }, {});
}

async function sendAnswer(message: InboxItemDto, answer: Answer): Promise<ReplyOutcome> {
    let outcome: ReplyOutcome;
    try {
        outcome = await changeMessage<ReplyOutcome>(message.id, 'POST', 'reply', {
            text: answer.text,
            optionId: answer.option?.id,
        });
    } catch (error) {
        const status = refusedStatus(error);
        if (status === 409) {
            const current = await loadMessage(message.id);
            if (current.status !== 'open') refuseAnswered(current);
        }
        if (status === null) throw error;
        throw toRefusal(error, `Open it at ${await messageAddress(message.id)}`);
    }
    if (outcome.routed === 'already-decided') {
        refuseAnswered(outcome.item);
    }
    return outcome;
}

async function reply(
    id: string,
    typed: string | undefined,
    options: ReplyOptions,
): Promise<ReplyOutcome | null> {
    const message = await loadMessage(id);
    if (message.status !== 'open') {
        refuseAnswered(message);
    }
    const answer = readAnswer(message, typed, options);
    const isWanted = await askPerson(message, answer, options);
    if (!isWanted) {
        return null;
    }
    return sendAnswer(message, answer);
}

/** An escalation may name no Agent, and then there is no command to follow the run. */
function describeFollow({ item, runId }: ReplyOutcome): string {
    if (!item.agentId || !runId) {
        return '';
    }
    return ` Follow it with: works agent follow ${item.agentId} ${runId}`;
}

function describeWork(outcome: ReplyOutcome): string | null {
    const follow = describeFollow(outcome);
    switch (outcome.restart) {
        case 'injected':
            return 'The Agent reads it before its next step.';
        case 'resumed':
            return `The Agent works on with it.${follow}`;
        case 'queued':
            return `The Agent works on with it as soon as a place is free.${follow}`;
        default:
            return null;
    }
}

function printOutcome(outcome: ReplyOutcome | null): void {
    if (!outcome) {
        console.log(chalk.yellow('Nothing was sent.'));
        return;
    }
    if (outcome.routed === 'none') {
        console.log(chalk.green('✓ Your answer is saved.'), 'No run was waiting for it.');
        return;
    }
    console.log(chalk.green('✓ Your answer is sent.'));
    if (outcome.restart === 'failed') {
        console.log(chalk.yellow('The work did not start again by itself. Start it once more.'));
    }
    const work = describeWork(outcome);
    if (work) {
        console.log(chalk.gray(work));
    }
}

const command = new Command('reply')
    .description('Answer a message. An approval or an escalation asks you once more')
    .argument('<message>', 'Its id')
    .argument('[text]', 'Your answer, in quotes')
    .option('--choose <answer>', 'One of the answers the message offers')
    .option('--file <path>', 'Take your answer from a file');

export const replyCommand = addJsonOption(command).action(
    async (id: string, text: string | undefined, options: ReplyOptions) => {
        await runPlatformCommand(options, () => reply(id, text, options), printOutcome);
    },
);
