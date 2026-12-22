'use client';

import { useMounted } from '@/lib/hooks/use-mounted';
import { useFormatter, useLocale } from 'next-intl';

type DateTimeValue = string | number | Date | null | undefined;

/** `Dec 22, 2026, 1:01 PM`: what a date with a time looks like unless a screen asks otherwise. */
const DATE_AND_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

/** `Dec 22, 2026`, with the month in letters in every language. */
export const SHORT_DATE: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
};

/** `01:01 PM` */
export const CLOCK_TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

const MINUTE_MS = 60_000;

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = `${locale} ${JSON.stringify(options)}`;
    const cached = formatterCache.get(key);
    if (cached) return cached;
    const formatter = new Intl.DateTimeFormat(locale, options);
    formatterCache.set(key, formatter);
    return formatter;
}

function toDate(value: DateTimeValue): Date | null {
    if (value === null || value === undefined || value === '') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: DateTimeValue, locale: string, options = DATE_AND_TIME): string {
    const date = toDate(value);
    if (!date) return '—';
    return formatterFor(locale, options).format(date);
}

/**
 * The text `ShowDateTime` shows, for a message that takes the time as a placeholder. Empty until
 * mounted: the server does not know the visitor's time zone.
 */
export function useDateTimeText() {
    const locale = useLocale();
    const mounted = useMounted();

    return (value: DateTimeValue, options?: Intl.DateTimeFormatOptions): string => {
        if (!mounted) {
            return '';
        }
        return formatDate(value, locale, options);
    };
}

/**
 * `2 hours ago` or `in 3 days` in the page's language. Less than a minute is `now`, because the
 * text does not count on. Empty until mounted, like the absolute time beside it.
 */
export function useRelativeTimeText() {
    const format = useFormatter();
    const mounted = useMounted();

    return (value: DateTimeValue): string => {
        if (!mounted) {
            return '';
        }
        const date = toDate(value);
        if (!date) return '—';
        const now = new Date();
        const isWithinAMinute = Math.abs(date.getTime() - now.getTime()) < MINUTE_MS;
        return format.relativeTime(isWithinAMinute ? now : date, now);
    };
}

export function ShowDateTime({
    value,
    default: defaultValue,
    customFormatter,
}: {
    value?: string | null;
    default?: React.ReactNode | string;
    customFormatter?: (date: string, locale: string) => string;
}) {
    const locale = useLocale();
    const mounted = useMounted();

    if (!mounted) {
        return null;
    }

    const formatDateFn = customFormatter || formatDate;

    return <>{value ? formatDateFn(value, locale) : defaultValue}</>;
}
