'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { NotificationMatrixEventDto } from '@ever-works/contracts';

/**
 * The events with their name and description in the reader's language. An event of a plugin, or one
 * this build does not know, keeps the words the API sent.
 */
export function useEventsInWords(
    events: readonly NotificationMatrixEventDto[],
): NotificationMatrixEventDto[] {
    const t = useTranslations('notifications-v2.preferences.events');
    return useMemo(
        () =>
            events.map((event) => {
                const title = `${event.key}.title` as never;
                const description = `${event.key}.description` as never;
                const isKnown = event.source === 'core' && t.has(title) && t.has(description);
                if (!isKnown) return event;
                return { ...event, title: t(title), description: t(description) };
            }),
        [events, t],
    );
}
