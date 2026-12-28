import { useCallback, useRef, useState } from 'react';

export const CHATS_PAGE_SIZE = 50;

export interface ChatsPage<Row> {
    conversations: Row[];
    total: number;
}

type ReadState = 'idle' | 'loading' | 'failed';

/**
 * A list of chats that starts with the latest ones and grows by a page at a
 * time. `readPage` must keep its identity between renders and throw when the
 * page could not be read.
 */
export function usePagedChats<Row extends { id: string }>(
    readPage: (offset: number) => Promise<ChatsPage<Row>>,
) {
    /** Null until the first page was read. */
    const [rows, setRows] = useState<Row[] | null>(null);
    const [latestRead, setLatestRead] = useState<ReadState>('idle');
    const [olderRead, setOlderRead] = useState<ReadState>('idle');
    const [hasOlder, setHasOlder] = useState(false);
    const nextOffset = useRef(0);
    /** A page that was asked for before the list was read again no longer belongs to it. */
    const listNumber = useRef(0);

    const acceptPage = useCallback((page: ChatsPage<Row>) => {
        nextOffset.current += page.conversations.length;
        const gotSome = page.conversations.length > 0;
        setHasOlder(gotSome && nextOffset.current < page.total);
    }, []);

    const showLatest = useCallback(async () => {
        const number = ++listNumber.current;
        setLatestRead('loading');
        setOlderRead('idle');
        try {
            const page = await readPage(0);
            if (number !== listNumber.current) return;
            nextOffset.current = 0;
            acceptPage(page);
            setRows(page.conversations);
            setLatestRead('idle');
        } catch {
            if (number === listNumber.current) setLatestRead('failed');
        }
    }, [readPage, acceptPage]);

    const showOlder = useCallback(async () => {
        const number = listNumber.current;
        setOlderRead('loading');
        try {
            const page = await readPage(nextOffset.current);
            if (number !== listNumber.current) return;
            acceptPage(page);
            setRows((current) => {
                const known = current ?? [];
                const knownIds = new Set(known.map((row) => row.id));
                return [...known, ...page.conversations.filter((row) => !knownIds.has(row.id))];
            });
            setOlderRead('idle');
        } catch {
            if (number === listNumber.current) setOlderRead('failed');
        }
    }, [readPage, acceptPage]);

    /** Takes a deleted chat out; the older ones move up by one on the server too. */
    const removeRow = useCallback((id: string) => {
        nextOffset.current = Math.max(0, nextOffset.current - 1);
        setRows((current) => current?.filter((row) => row.id !== id) ?? null);
    }, []);

    const clear = useCallback(() => {
        listNumber.current += 1;
        setRows(null);
        setHasOlder(false);
    }, []);

    return { rows, latestRead, olderRead, hasOlder, showLatest, showOlder, removeRow, clear };
}
