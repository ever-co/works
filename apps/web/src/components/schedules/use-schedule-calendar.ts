'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getScheduleCalendar } from '@/app/actions/dashboard/schedules';
import type { ScheduleCalendar } from '@/lib/api/schedules';
import { pageParamsFor, type SchedulesFilterState } from './schedules-filters.shared';

/** The list is read again as often. */
const REFRESH_MS = 60_000;

/**
 * The times of the schedules between two moments, read again every minute
 * while the page is open. A failed refresh keeps the times on screen; only a
 * window that was never read shows a failure.
 */
export function useScheduleCalendar(filters: SchedulesFilterState, from: string, to: string) {
    const [calendar, setCalendar] = useState<ScheduleCalendar | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [hasFailed, setHasFailed] = useState(false);
    /** Only the newest read may write: a slow older week never replaces the one on screen. */
    const newestRead = useRef(0);
    const isReading = useRef(false);

    const read = useCallback(async () => {
        const request = ++newestRead.current;
        isReading.current = true;
        const response = await getScheduleCalendar({ ...pageParamsFor(filters), from, to }).catch(
            () => ({ ok: false as const }),
        );
        if (request !== newestRead.current) return null;
        isReading.current = false;
        return response;
    }, [filters, from, to]);

    const load = useCallback(async () => {
        setIsLoading(true);
        const response = await read();
        if (!response) return;
        setCalendar(response.ok ? response.calendar : null);
        setHasFailed(!response.ok);
        setIsLoading(false);
    }, [read]);

    const refresh = useCallback(async () => {
        const isHidden = document.visibilityState !== 'visible';
        if (isHidden || isReading.current) return;
        const response = await read();
        if (!response?.ok) return;
        setCalendar(response.calendar);
        setHasFailed(false);
    }, [read]);

    useEffect(() => {
        void load();
    }, [load]);

    useEffect(() => {
        const onRefresh = () => void refresh();
        const timer = window.setInterval(onRefresh, REFRESH_MS);
        document.addEventListener('visibilitychange', onRefresh);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onRefresh);
        };
    }, [refresh]);

    return { calendar, isLoading, hasFailed, load };
}
