'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { RefreshCw } from 'lucide-react';
import type { PublishedBoardDto } from '@ever-works/contracts/api';
import { Button } from '@/components/ui/button';
import {
    createPublishedBoardFeed,
    firstBoardState,
    type PublishedBoardFeed,
    type PublishedBoardState,
    type ReadProblem,
} from '@/lib/shared-view/published-board-feed';
import { createPublishedBoardReader } from '@/lib/shared-view/published-board-reader';
import { usePublishedAge } from './PublishedAge';
import { PublishedBoard, PublishedBoardSkeleton } from './PublishedBoard';
import { PublishedShell } from './PublishedShell';
import { SharedViewNotActive } from './SharedViewNotActive';

interface PublishedViewProps {
    token: string;
    /** `null` when the server could not open the view yet; the page then opens it itself. */
    viewSession: string | null;
    board: PublishedBoardDto | null;
    problem: ReadProblem | null;
}

function isTypingTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && target.matches('input, textarea, [contenteditable]');
}

/** `r` reads the board again, or starts a stopped page up. */
function useRefreshKey(feed: PublishedBoardFeed) {
    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
            if (event.key !== 'r' || isShortcut || isTypingTarget(event.target)) return;
            void feed.resume();
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [feed]);
}

function problemTextKey(state: PublishedBoardState) {
    if (!state.problem) return null;
    if (state.problem === 'throttled') return 'throttled';
    if (state.board) return 'refreshFailed';
    return 'loadFailed';
}

function ProblemNotice({
    state,
    onRefresh,
}: {
    state: PublishedBoardState;
    onRefresh: () => void;
}) {
    const t = useTranslations('share');

    const textKey = problemTextKey(state);
    if (!textKey) return null;

    return (
        <div
            role="status"
            className="mb-6 flex flex-col items-start justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-text dark:text-text-dark sm:flex-row sm:items-center"
        >
            <p>{t(textKey)}</p>
            <Button size="sm" loading={state.isReading} onClick={onRefresh}>
                {t('refresh')}
            </Button>
        </div>
    );
}

function Freshness({ state, feed }: { state: PublishedBoardState; feed: PublishedBoardFeed }) {
    const t = useTranslations('share');
    const ageOf = usePublishedAge(state.now);

    if (!state.board) return null;

    const isPaused = state.phase === 'paused';
    return (
        <>
            {isPaused && <span className="font-medium">{t('paused')}</span>}
            {isPaused && <span aria-hidden="true">·</span>}
            <span>{t('updated', { time: ageOf(state.board.generatedAt) })}</span>
            {isPaused ? (
                <Button size="sm" className="ms-2" onClick={() => void feed.resume()}>
                    {t('resume')}
                </Button>
            ) : (
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('refresh')}
                    title={t('refresh')}
                    disabled={state.isReading}
                    onClick={() => void feed.refresh()}
                >
                    <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                </Button>
            )}
        </>
    );
}

/** The open page behind a share link: the server's first board, then a fresh one every 20 seconds. */
export function PublishedView({ token, viewSession, board, problem }: PublishedViewProps) {
    const [feed] = useState(() =>
        createPublishedBoardFeed(
            createPublishedBoardReader(token, viewSession),
            firstBoardState(board, problem),
        ),
    );
    const state = useSyncExternalStore(feed.subscribe, feed.getState, feed.getState);
    useEffect(() => feed.start(), [feed]);
    useRefreshKey(feed);

    if (state.phase === 'notActive') return <SharedViewNotActive />;

    return (
        <PublishedShell
            workspaceName={state.board?.workspaceName ?? ''}
            status={<Freshness state={state} feed={feed} />}
        >
            <ProblemNotice state={state} onRefresh={() => void feed.refresh()} />
            {state.board ? (
                <PublishedBoard board={state.board} now={state.now} />
            ) : (
                <PublishedBoardSkeleton />
            )}
        </PublishedShell>
    );
}
