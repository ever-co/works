'use client';

import { useFormatter, useTranslations } from 'next-intl';

const JUST_NOW_MS = 60_000;

/** How long ago something happened, counted from the time the board was read at. */
export function usePublishedAge(now: number): (at: string) => string {
    const t = useTranslations('share');
    const format = useFormatter();

    return (at) => {
        const time = new Date(at);
        const isJustNow = now - time.getTime() < JUST_NOW_MS;
        if (isJustNow) return t('justNow');
        return format.relativeTime(time, now);
    };
}
