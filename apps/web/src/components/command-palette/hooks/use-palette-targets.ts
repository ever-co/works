'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { listPaletteTargetsAction } from '@/app/actions/dashboard/palette-commands';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';
import type {
    PaletteTarget,
    PaletteTargetKind,
    PaletteTargetPage,
} from '@/lib/palette/command-targets';
import { localMatchScore } from '../registry/local-match';

export const PALETTE_TARGETS_DEBOUNCE_MS = 200;

export interface UsePaletteTargetsResult {
    /** What fits the typed words. */
    targets: PaletteTarget[];
    /** The first list, or the answer to the typed words, is still on its way. */
    isLoading: boolean;
    /** Why the list could not be read, or null. */
    failure: string | null;
    /** The workspace holds more than the list shows: typing finds the others. */
    hasMore: boolean;
    retry: () => void;
}

interface FoundTargets {
    search: string;
    page: PaletteTargetPage;
}

/** The targets whose name fits the words, best fit first, otherwise in the order they came. */
function matching(targets: readonly PaletteTarget[], words: string): PaletteTarget[] {
    const scored: Array<{ target: PaletteTarget; score: number }> = [];
    for (const target of targets) {
        const score = localMatchScore(words, target.name, '', [target.detail ?? '']);
        if (score !== null) scored.push({ target, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map(({ target }) => target);
}

/**
 * The records a command can act on. The newest ones are read once, when the list opens, and typing
 * filters them in the browser. The API is asked again only when it holds more than one read
 * returns.
 */
export function usePaletteTargets(kind: PaletteTargetKind, query: string): UsePaletteTargetsResult {
    const t = useTranslations('common.ui');
    const answerOf = useAnswerOf();
    const [newest, setNewest] = useState<PaletteTargetPage | null>(null);
    const [found, setFound] = useState<FoundTargets | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const words = query.trim();

    const read = useCallback(
        async (search: string): Promise<PaletteTargetPage | string> => {
            const answer = await answerOf(listPaletteTargetsAction(kind, search), {
                canRepeat: true,
            });
            if (isLostAnswer(answer)) return answer.error;
            if (!answer.ok) return answer.message ?? t('listLoadFailed');
            return answer.page;
        },
        [answerOf, kind, t],
    );

    useEffect(() => {
        let isCurrent = true;
        void read('').then((answer) => {
            if (!isCurrent) return;
            if (typeof answer === 'string') {
                setFailure(answer);
                return;
            }
            setFailure(null);
            setNewest(answer);
        });
        return () => {
            isCurrent = false;
        };
    }, [read, attempt]);

    const needsSearch = newest !== null && !newest.isComplete && words !== '';
    useEffect(() => {
        if (!needsSearch) return undefined;
        let isCurrent = true;
        const timer = setTimeout(() => {
            void read(words).then((answer) => {
                if (!isCurrent) return;
                if (typeof answer === 'string') {
                    setFailure(answer);
                    return;
                }
                setFailure(null);
                setFound({ search: words, page: answer });
            });
        }, PALETTE_TARGETS_DEBOUNCE_MS);
        return () => {
            isCurrent = false;
            clearTimeout(timer);
        };
    }, [needsSearch, read, words, attempt]);

    const retry = useCallback(() => {
        setFailure(null);
        setAttempt((value) => value + 1);
    }, []);

    let foundPage: PaletteTargetPage | null = null;
    if (needsSearch && found !== null && found.search === words) foundPage = found.page;

    let targets: PaletteTarget[] = [];
    if (foundPage) targets = foundPage.targets;
    else if (newest) targets = matching(newest.targets, words);

    const isWaitingForSearch = needsSearch && foundPage === null;
    const isLoading = failure === null && (newest === null || isWaitingForSearch);
    const shownPage = foundPage ?? newest;
    const hasMore = shownPage?.isComplete === false;
    return { targets, isLoading, failure, hasMore, retry };
}
