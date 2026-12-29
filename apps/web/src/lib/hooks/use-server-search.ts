'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLatestRef } from './use-latest-ref';

const SEARCH_DELAY_MS = 300;

interface Answer<Page> {
    term: string;
    /** `null` when the server gave no answer. */
    page: Page | null;
}

export type ServerSearchState<Page> =
    | { status: 'idle' }
    | { status: 'searching' }
    | { status: 'failed' }
    | { status: 'found'; page: Page };

function stateOf<Page>(term: string, answer: Answer<Page> | null): ServerSearchState<Page> {
    if (term === '') return { status: 'idle' };
    if (answer?.term !== term) return { status: 'searching' };
    if (answer.page === null) return { status: 'failed' };
    return { status: 'found', page: answer.page };
}

/**
 * Asks the server for what is typed, shortly after the last key, and drops the answer to an older
 * text that comes in late. `search` rejects when it got no answer.
 */
export function useServerSearch<Page>(search: (term: string) => Promise<Page>) {
    const [text, setText] = useState('');
    const [answer, setAnswer] = useState<Answer<Page> | null>(null);
    const [attempt, setAttempt] = useState(0);
    const latestSearch = useLatestRef(search);
    const term = text.trim();

    useEffect(() => {
        if (term === '') return;
        let isStale = false;
        const ask = async () => {
            const page = await latestSearch.current(term).catch(() => null);
            if (!isStale) setAnswer({ term, page });
        };
        const timer = setTimeout(() => void ask(), SEARCH_DELAY_MS);
        return () => {
            isStale = true;
            clearTimeout(timer);
        };
    }, [term, attempt, latestSearch]);

    const searchAgain = useCallback(() => {
        setAnswer(null);
        setAttempt((count) => count + 1);
    }, []);

    return { text, setText, state: stateOf(term, answer), searchAgain };
}
