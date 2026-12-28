import type { PublishedBoardDto, SharedViewSessionDto } from '@ever-works/contracts/api';
import { readSharedViewAnswer, type SharedViewAnswer } from './shared-view-answer';

/** A visitor's reads carry no cookie, signed in or not. */
const ANONYMOUS_READ: RequestInit = { cache: 'no-store', credentials: 'omit' };

export type PublishedBoardReader = () => Promise<SharedViewAnswer<PublishedBoardDto>>;

function readBoard(viewSession: string): Promise<SharedViewAnswer<PublishedBoardDto>> {
    // eslint-disable-next-line no-restricted-syntax -- a visitor reads by the link alone, in no workspace
    const request = fetch('/api/share/board', {
        ...ANONYMOUS_READ,
        headers: { Authorization: `Bearer ${viewSession}` },
    });
    return readSharedViewAnswer(request);
}

function openSession(token: string): Promise<SharedViewAnswer<SharedViewSessionDto>> {
    // eslint-disable-next-line no-restricted-syntax -- a visitor reads by the link alone, in no workspace
    const request = fetch('/api/share/session', {
        ...ANONYMOUS_READ,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
    });
    return readSharedViewAnswer(request);
}

/**
 * Reads the board of one open page. A view session ends after a quarter of an hour and a replaced
 * link ends it at once, with the same answer; only presenting the token again tells the two apart.
 */
export function createPublishedBoardReader(
    token: string,
    firstViewSession: string | null,
): PublishedBoardReader {
    let viewSession = firstViewSession;

    async function readWithNewSession(): Promise<SharedViewAnswer<PublishedBoardDto>> {
        const opened = await openSession(token);
        if (opened.kind !== 'ok') return opened;
        viewSession = opened.value.viewSession;
        return readBoard(viewSession);
    }

    return async function read() {
        if (!viewSession) return readWithNewSession();
        const answer = await readBoard(viewSession);
        if (answer.kind !== 'notActive') return answer;
        viewSession = null;
        return readWithNewSession();
    };
}
