import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider, useFormatter } from 'next-intl';
import type { GetRequestConfigParams } from 'next-intl/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cookieJar = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
    cookies: async () => ({
        get: (name: string) => {
            const value = cookieJar.get(name);
            return value === undefined ? undefined : { name, value };
        },
    }),
}));
vi.mock('next-intl/server', () => ({ getRequestConfig: (config: unknown) => config }));

import requestConfig from './request';
import { PageTimeZoneProvider } from '@/components/time-zone/PageTimeZone';
import { BROWSER_TIMEZONE_COOKIE } from '@/lib/browser-timezone';
import { SAVED_TIMEZONE_COOKIE } from '@/lib/saved-time-zone-cookie';

const MIDNIGHT_UTC = new Date('2026-12-28T00:00:00.000Z');

function NextRun() {
    const format = useFormatter();
    return <time>{format.dateTime(MIDNIGHT_UTC, { hour: '2-digit', hourCycle: 'h23' })}</time>;
}

async function serverRenderedHour(): Promise<string | undefined> {
    const params: GetRequestConfigParams = { requestLocale: Promise.resolve('en') };
    const { locale, messages, timeZone } = await requestConfig(params);
    const html = renderToString(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone={timeZone}>
            <PageTimeZoneProvider>
                <NextRun />
            </PageTimeZoneProvider>
        </NextIntlClientProvider>,
    );
    return /<time>(\d+)<\/time>/.exec(html)?.[1];
}

describe('the time zone of a server render', () => {
    beforeEach(() => cookieJar.clear());

    it('is the zone chosen in Settings, whatever zone the browser is in', async () => {
        cookieJar.set(SAVED_TIMEZONE_COOKIE, 'Asia/Tokyo');
        cookieJar.set(BROWSER_TIMEZONE_COOKIE, 'America/New_York');
        expect(await serverRenderedHour()).toBe('09');
    });

    it('is the zone of the browser when none was chosen', async () => {
        cookieJar.set(BROWSER_TIMEZONE_COOKIE, 'America/New_York');
        expect(await serverRenderedHour()).toBe('19');
    });

    it('is UTC when neither is known', async () => {
        expect(await serverRenderedHour()).toBe('00');
    });

    it('skips a damaged zone and takes the next one', async () => {
        cookieJar.set(SAVED_TIMEZONE_COOKIE, 'Asia/Nowhere');
        cookieJar.set(BROWSER_TIMEZONE_COOKIE, 'America/New_York');
        expect(await serverRenderedHour()).toBe('19');

        cookieJar.set(BROWSER_TIMEZONE_COOKIE, '%E0%A4%A');
        expect(await serverRenderedHour()).toBe('00');
    });
});
