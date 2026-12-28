import type { InboxItemDto } from '@ever-works/contracts';
import { webAddress } from '../../services/web-address';
import { oneLine } from '../../utils/plain-text';
import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';

function requireMessageId(id: string): void {
    if (!FLEET_CLI_UUID.test(id)) {
        throw new CommandRefusal(
            'invalid',
            `"${id}" is not the id of a message. "works inbox list" shows the ids.`,
            { option: '<message>' },
        );
    }
}

export async function loadMessage(id: string): Promise<InboxItemDto> {
    requireMessageId(id);
    return fleetRequest<InboxItemDto>({ method: 'GET', path: `/inbox/${id}` });
}

/** `read`, `archive` or `reply` on one message. */
export async function changeMessage<T>(
    id: string,
    method: 'POST' | 'PATCH',
    action: string,
    body?: Record<string, unknown>,
): Promise<T> {
    requireMessageId(id);
    return fleetRequest<T>({ method, path: `/inbox/${id}/${action}`, body });
}

export function messageAddress(id: string): Promise<string> {
    return webAddress(`/inbox?id=${id}`);
}

/** `answered on 12/28/2026, 2:04 PM: "Staging, the small one"`, or the bare status. */
export function describeAnswer(message: InboxItemDto): string {
    let words: string = message.status;
    if (message.answeredAt) {
        words = `answered on ${new Date(message.answeredAt).toLocaleString()}`;
    }
    const option = message.options?.find(({ id }) => id === message.answerOptionId);
    const answer = [option?.label, message.answerText].filter(Boolean).join(', ');
    if (!answer) {
        return words;
    }
    return `${words}: "${oneLine(answer, 200)}"`;
}
