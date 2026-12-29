'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readTaskChatAction } from '@/app/actions/tasks';
import type { TaskChatMessage } from '@/lib/api/tasks';
import { useIsomorphicLayoutEffect, useLatestRef } from '@/lib/hooks/use-latest-ref';
import { useVisiblePoll } from '@/lib/hooks/use-visible-poll';
import {
    earlierCount,
    lastNewMessage,
    TASK_CHAT_PART_SIZE,
    withEarlierPart,
    withEditedMessage,
    withNewestPart,
    withSentMessage,
    type TaskChatThread,
} from './task-chat-thread.shared';

export const TASK_CHAT_POLL_MS = 10_000;
/** An Agent that is mentioned often answers at once. */
export const TASK_CHAT_AFTER_SENT_MS = 3_000;
/** A tab nobody touches for this long stops asking until it is used again. */
export const TASK_CHAT_IDLE_MS = 30 * 60_000;

/** When the person last used this tab. */
function useLastUse() {
    const lastUse = useRef(0);
    useEffect(() => {
        const use = () => {
            lastUse.current = Date.now();
        };
        use();
        const events = ['pointerdown', 'keydown', 'visibilitychange'] as const;
        for (const name of events) document.addEventListener(name, use, { passive: true });
        return () => {
            for (const name of events) document.removeEventListener(name, use);
        };
    }, []);
    return lastUse;
}

/** Keeps the message the person reads where it is on the screen while others come in above it. */
function useKeptPlace(messages: readonly TaskChatMessage[]) {
    const listRef = useRef<HTMLUListElement | null>(null);
    const kept = useRef<{ element: Element; top: number } | null>(null);

    const keepPlace = useCallback(() => {
        const element = listRef.current?.firstElementChild;
        if (element) kept.current = { element, top: element.getBoundingClientRect().top };
    }, []);

    useIsomorphicLayoutEffect(() => {
        const place = kept.current;
        if (!place) return;
        kept.current = null;
        const moved = place.element.getBoundingClientRect().top - place.top;
        // The page scrolls inside this element, not in the document.
        document.getElementById('main-content')?.scrollBy({ top: moved, behavior: 'instant' });
    }, [messages]);

    return { listRef, keepPlace };
}

/**
 * The chat of a Task: its newest messages first of all, the earlier ones on
 * request, and what others write while the page is open.
 */
export function useTaskChat(
    taskId: string,
    initialMessages: TaskChatMessage[],
    initialTotal: number | null,
) {
    const [thread, setThread] = useState<TaskChatThread>({
        messages: initialMessages,
        total: initialTotal,
    });
    const [arrived, setArrived] = useState<TaskChatMessage | null>(null);
    const [isLoadingEarlier, setIsLoadingEarlier] = useState(false);
    const [hasEarlierFailed, setHasEarlierFailed] = useState(false);
    const latestThread = useLatestRef(thread);
    const lastUse = useLastUse();
    const ownChanges = useRef(0);
    const { listRef, keepPlace } = useKeptPlace(thread.messages);

    const readNewest = useCallback(async () => {
        const changesBefore = ownChanges.current;
        const part = { newest: true, limit: TASK_CHAT_PART_SIZE } as const;
        const page = await readTaskChatAction(taskId, part).catch(() => null);
        if (!page || page.total === null) return;
        // This answer may not know what the person sent or changed meanwhile.
        if (ownChanges.current !== changesBefore) return;
        const next = withNewestPart(latestThread.current, page.messages, page.total);
        const added = lastNewMessage(latestThread.current, next);
        setThread(next);
        if (added) setArrived(added);
    }, [taskId, latestThread]);

    const readUnlessIdle = useCallback(async () => {
        if (Date.now() - lastUse.current >= TASK_CHAT_IDLE_MS) return;
        await readNewest();
    }, [lastUse, readNewest]);

    // An API that does not tell the total does not know how to give the newest messages either.
    const canFollow = initialTotal !== null;
    useVisiblePoll(readUnlessIdle, TASK_CHAT_POLL_MS, canFollow);

    const [sentCount, setSentCount] = useState(0);
    useEffect(() => {
        if (sentCount === 0 || !canFollow) return;
        const timer = setTimeout(() => void readNewest(), TASK_CHAT_AFTER_SENT_MS);
        return () => clearTimeout(timer);
    }, [sentCount, canFollow, readNewest]);

    const addSent = (sent: TaskChatMessage) => {
        ownChanges.current += 1;
        setThread((current) => withSentMessage(current, sent));
        setSentCount((count) => count + 1);
    };

    const replaceEdited = (edited: TaskChatMessage) => {
        ownChanges.current += 1;
        setThread((current) => withEditedMessage(current, edited));
    };

    const hidden = earlierCount(thread);
    const loadEarlier = async () => {
        if (isLoadingEarlier) return;
        const limit = Math.min(TASK_CHAT_PART_SIZE, hidden);
        const offset = hidden - limit;
        setIsLoadingEarlier(true);
        const page = await readTaskChatAction(taskId, { offset, limit }).catch(() => null);
        setIsLoadingEarlier(false);
        setHasEarlierFailed(page === null);
        if (!page) return;
        // The newest part may be on its way: its answer is about a list that is no longer shown.
        ownChanges.current += 1;
        keepPlace();
        setThread((current) => withEarlierPart(current, page.messages, offset));
        // The button goes with the last part, and the focus would go with it.
        if (offset === 0) listRef.current?.focus({ preventScroll: true });
    };

    return {
        messages: thread.messages,
        listRef,
        earlierCount: hidden,
        isLoadingEarlier,
        hasEarlierFailed,
        loadEarlier,
        /** The last message somebody else wrote while the page was open. */
        arrived,
        addSent,
        replaceEdited,
    };
}
