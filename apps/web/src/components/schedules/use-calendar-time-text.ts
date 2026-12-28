'use client';

import { useMemo } from 'react';
import { useLocale } from 'next-intl';
import { usePageTimeZone } from '@/components/time-zone/PageTimeZone';

/** The times and days of the calendar, in the page's language and time zone. */
export function useCalendarTimeText() {
    const locale = useLocale();
    const timeZone = usePageTimeZone();

    return useMemo(() => {
        const clock = { hour: '2-digit', minute: '2-digit' } as const;
        const date = { weekday: 'short', day: 'numeric', month: 'short' } as const;
        const time = new Intl.DateTimeFormat(locale, { ...clock, timeZone });
        const day = new Intl.DateTimeFormat(locale, { ...date, timeZone });
        const dayAndTime = new Intl.DateTimeFormat(locale, { ...date, ...clock, timeZone });
        return {
            /** `09:00` */
            time: (iso: string) => time.format(new Date(iso)),
            /** `Mon 14 Sep` */
            day: (iso: string) => day.format(new Date(iso)),
            /** `Mon 14 Sep, 09:00` */
            dayAndTime: (iso: string) => dayAndTime.format(new Date(iso)),
        };
    }, [locale, timeZone]);
}
