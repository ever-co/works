'use client';

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { NextIntlClientProvider, useLocale, useTimeZone } from 'next-intl';
import { detectPageTimeZone } from '@/lib/page-time-zone';

interface PageTimeZone {
    /** The zone the page shows its times in. */
    timeZone: string | undefined;
    /** The zone the server had when it rendered the page. */
    serverTimeZone: string | undefined;
}

const PageTimeZoneContext = createContext<PageTimeZone>({
    timeZone: undefined,
    serverTimeZone: undefined,
});

const subscribeNever = () => () => {};
const unknownOnTheServer = () => null;

/**
 * Gives every client component below it one time zone. The first render has the server's zone, so
 * it matches the HTML. From then on the browser decides: it knows its own zone on a first visit
 * and after a journey, when the server only has an old cookie or none.
 */
export function PageTimeZoneProvider({ children }: { children: ReactNode }) {
    const locale = useLocale();
    const serverTimeZone = useTimeZone();
    const detected = useSyncExternalStore(subscribeNever, detectPageTimeZone, unknownOnTheServer);
    const timeZone = detected ?? serverTimeZone;
    const value = useMemo(() => ({ timeZone, serverTimeZone }), [timeZone, serverTimeZone]);

    return (
        <PageTimeZoneContext.Provider value={value}>
            <NextIntlClientProvider locale={locale} timeZone={timeZone}>
                {children}
            </NextIntlClientProvider>
        </PageTimeZoneContext.Provider>
    );
}

/** The zone to format a time in; `undefined` outside the pages, which means the browser's own. */
export function usePageTimeZone(): string | undefined {
    return useContext(PageTimeZoneContext).timeZone;
}

export function useServerTimeZone(): string | undefined {
    return useContext(PageTimeZoneContext).serverTimeZone;
}
