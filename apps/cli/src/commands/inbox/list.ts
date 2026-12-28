import { Command } from 'commander';
import chalk from 'chalk';
import { INBOX_ITEM_KINDS, type InboxItemDto } from '@ever-works/contracts';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { resolveTaskId } from '../task/tasks';

/** The most messages the platform gives at once. */
const PAGE_SIZE = 100;

interface ListOptions extends ScriptOptions {
    unread?: boolean;
    task?: string;
    kind?: string;
    status?: string;
    limit: string;
}

interface InboxPage {
    data: InboxItemDto[];
    meta: { total: number; limit: number; offset: number; unreadCount: number };
}

interface InboxList {
    messages: InboxItemDto[];
    /** Every unread message, whatever the options narrow the list to. */
    unreadCount: number;
    /** True when `--limit` cut the list. */
    hasMore: boolean;
}

function readLimit(limit: string): number {
    const count = Number(limit);
    if (!Number.isInteger(count) || count < 1) {
        throw new CommandRefusal('invalid', '--limit must be a whole number above 0.', {
            option: '--limit',
        });
    }
    return count;
}

function checkKind(kind: string | undefined): void {
    if (kind === undefined) {
        return;
    }
    const kinds: readonly string[] = INBOX_ITEM_KINDS;
    if (!kinds.includes(kind)) {
        throw new CommandRefusal('invalid', `--kind must be one of ${kinds.join(', ')}.`, {
            option: '--kind',
        });
    }
}

function isAskedFor(message: InboxItemDto, options: ListOptions): boolean {
    if (options.unread && !message.unread) {
        return false;
    }
    return !options.kind || message.kind === options.kind;
}

/** Reads page after page: the platform itself does not filter by kind or by unread. */
async function listMessages(options: ListOptions): Promise<InboxList> {
    const limit = readLimit(options.limit);
    checkKind(options.kind);
    let taskId: string | undefined;
    if (options.task) {
        taskId = await resolveTaskId(options.task);
    }
    const messages: InboxItemDto[] = [];
    let offset = 0;
    while (true) {
        const page = await fleetRequest<InboxPage>({
            method: 'GET',
            path: '/inbox',
            query: { status: options.status, taskId, limit: PAGE_SIZE, offset },
        });
        messages.push(...page.data.filter((message) => isAskedFor(message, options)));
        offset += page.data.length;
        const isLastPage = page.data.length === 0 || offset >= page.meta.total;
        if (isLastPage || messages.length > limit) {
            return {
                messages: messages.slice(0, limit),
                unreadCount: page.meta.unreadCount,
                hasMore: messages.length > limit,
            };
        }
    }
}

function describeState(message: InboxItemDto): string {
    if (message.status === 'open' && message.unread) {
        return 'unread';
    }
    return message.status;
}

function printMessages({ messages, unreadCount, hasMore }: InboxList): void {
    if (messages.length === 0) {
        console.log(chalk.yellow('No messages found.'));
    } else {
        const rows = messages.map((message) => [
            describeState(message),
            message.kind,
            oneLine(message.title, 70),
            new Date(message.createdAt).toLocaleString(),
            message.id,
        ]);
        console.log(fleetTable([['STATE', 'KIND', 'TITLE', 'SINCE', 'ID'], ...rows]));
    }
    console.log(chalk.gray(`\nUnread: ${unreadCount}`));
    if (hasMore) {
        console.log(chalk.gray('There are more. See them with a higher --limit.'));
    }
}

const command = new Command('list')
    .description('List what waits for you: questions, approvals and notices, the newest first')
    .option('--unread', 'Only what you have not read')
    .option('--task <task>', 'Only about this Task: T-12 or its id')
    .option('--kind <kind>', `Only ${INBOX_ITEM_KINDS.join(', ')}`)
    .option('--status <status>', 'Only open, answered or archived (default: all but archived)')
    .option('--limit <n>', 'How many', '50');

export const listCommand = addJsonOption(command).action(async (options: ListOptions) => {
    await runPlatformCommand(options, () => listMessages(options), printMessages);
});
