'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
    readItemPictures,
    startItemPictures,
    type ItemPicturesState,
    type ItemRunRefusal,
} from '@/app/actions/dashboard/item-runs';
import { useTellRunRefusal } from './use-tell-run-refusal';

export type ItemPicturesProgress =
    | { name: 'idle' }
    | { name: 'starting' }
    | { name: 'running'; activityId: string }
    /** It runs, and only Activity can say how it ends. */
    | { name: 'unwatched' }
    | { name: 'refused'; refusal: ItemRunRefusal }
    | Exclude<ItemPicturesState, { name: 'running' }>;

export type ItemPicturesRun = {
    progress: ItemPicturesProgress;
    isOpen: boolean;
    open: () => void;
    close: () => void;
    start: () => Promise<void>;
    /** Load the list again, with the new pictures. */
    show: () => void;
};

type FollowedRun = { workId: string; progress: ItemPicturesProgress };

const LOOK_EVERY_MS = 5_000;
/** An entry that cannot be read this many times in a row is left to Activity. */
const MAX_FAILED_LOOKS = 5;
/** An hour. A server that went down in the middle of a run leaves its entry "in progress". */
const MAX_LOOKS = 720;

const IDLE: ItemPicturesProgress = { name: 'idle' };

function progressOf(run: FollowedRun, workId: string): ItemPicturesProgress {
    if (run.workId !== workId) {
        return IDLE;
    }
    return run.progress;
}

function watchedIdOf(progress: ItemPicturesProgress): string | null {
    if (progress.name !== 'running') {
        return null;
    }
    return progress.activityId;
}

/**
 * The run that takes the missing pictures of a Work's items. It belongs to the page, so it is
 * followed on every tab of the page and with its dialog closed.
 */
export function useItemPicturesRun(workId: string, onShow: () => void): ItemPicturesRun {
    const t = useTranslations('dashboard.workDetail.items.pictures');
    const tellRefusal = useTellRunRefusal();
    const [run, setRun] = useState<FollowedRun>({ workId, progress: IDLE });
    const [isOpen, setIsOpen] = useState(false);
    const progress = progressOf(run, workId);
    const watchedId = watchedIdOf(progress);

    const show = () => {
        setIsOpen(false);
        onShow();
    };

    /** The open dialog shows it itself. */
    const tellWhenClosed = (next: ItemPicturesProgress) => {
        if (isOpen) {
            return;
        }
        if (next.name === 'refused') {
            tellRefusal(next.refusal);
            return;
        }
        if (next.name === 'broken') {
            toast.error(t('broken'));
            return;
        }
        if (next.name !== 'ended') {
            return;
        }
        let description: string | undefined;
        if (next.failed > 0) {
            description = t('failed', { count: next.failed });
        }
        if (next.saved === 0) {
            toast.error(t('noneSaved'), { description });
            return;
        }
        toast.success(t('saved', { count: next.saved }), {
            description,
            action: { label: t('show'), onClick: show },
        });
    };
    const tellNow = useRef(tellWhenClosed);

    useEffect(() => {
        tellNow.current = tellWhenClosed;
    });

    useEffect(() => {
        if (watchedId === null) return;
        let isCancelled = false;
        let timer: number | undefined;
        let looks = 0;
        let failedLooks = 0;

        const lookLater = () => {
            timer = window.setTimeout(() => void look(), LOOK_EVERY_MS);
        };

        const look = async () => {
            const found = await readItemPictures(watchedId).catch(() => null);
            if (isCancelled) return;
            const hasEnded = found !== null && found.name !== 'running';
            if (hasEnded) {
                setRun({ workId, progress: found });
                tellNow.current(found);
                return;
            }
            looks += 1;
            failedLooks += 1;
            if (found !== null) {
                failedLooks = 0;
            }
            const isLost = failedLooks >= MAX_FAILED_LOOKS || looks >= MAX_LOOKS;
            if (isLost) {
                setRun({ workId, progress: { name: 'unwatched' } });
                return;
            }
            lookLater();
        };

        lookLater();
        return () => {
            isCancelled = true;
            window.clearTimeout(timer);
        };
    }, [watchedId, workId]);

    const start = async () => {
        setRun({ workId, progress: { name: 'starting' } });
        const next = await startedProgress(workId);
        setRun({ workId, progress: next });
        tellNow.current(next);
    };

    /** Opening it again after a run asks from the beginning. */
    const open = () => {
        const isGoing = progress.name === 'starting' || progress.name === 'running';
        if (!isGoing) {
            setRun({ workId, progress: IDLE });
        }
        setIsOpen(true);
    };

    return { progress, isOpen, open, close: () => setIsOpen(false), start, show };
}

async function startedProgress(workId: string): Promise<ItemPicturesProgress> {
    try {
        const answer = await startItemPictures(workId);
        if (!answer.started) {
            return { name: 'refused', refusal: answer.refusal };
        }
        if (!answer.activityId) {
            return { name: 'unwatched' };
        }
        return { name: 'running', activityId: answer.activityId };
    } catch (error) {
        console.error('Item pictures did not start:', error);
        return { name: 'refused', refusal: { reason: 'other', message: '' } };
    }
}
