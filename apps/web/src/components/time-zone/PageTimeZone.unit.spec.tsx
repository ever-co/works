import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider, useFormatter } from 'next-intl';

const refresh = vi.fn();
const router = { refresh };
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));

import { ShowDateTime } from '@/components/ui/show-datetime';
import {
    BROWSER_TIMEZONE_COOKIE,
    readTimezoneCookie,
    timezoneCookie,
} from '@/lib/browser-timezone';
import { SAVED_TIMEZONE_COOKIE } from '@/lib/saved-time-zone-cookie';
import { PageTimeZoneProvider } from './PageTimeZone';
import { SavedTimeZone } from './SavedTimeZone';

const MIDNIGHT_UTC = '2026-12-28T00:00:00.000Z';

function FormattedByNextIntl() {
    const format = useFormatter();
    return (
        <span data-testid="next-intl">
            {format.dateTime(new Date(MIDNIGHT_UTC), { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
    );
}

function Page({ serverZone, children }: { serverZone: string; children?: ReactNode }) {
    return (
        <NextIntlClientProvider locale="en" messages={{}} timeZone={serverZone}>
            <PageTimeZoneProvider>
                <FormattedByNextIntl />
                <span data-testid="show-date-time">
                    <ShowDateTime value={MIDNIGHT_UTC} />
                </span>
                {children}
            </PageTimeZoneProvider>
        </NextIntlClientProvider>
    );
}

function shownTimes(): string[] {
    return ['next-intl', 'show-date-time'].map((id) => {
        const text = screen.getByTestId(id).textContent ?? '';
        return text.replaceAll(/\s/g, ' ');
    });
}

function forgetZones() {
    for (const name of [SAVED_TIMEZONE_COOKIE, BROWSER_TIMEZONE_COOKIE]) {
        document.cookie = `${name}=; path=/; max-age=0`;
    }
}

function saveZone(timeZone: string) {
    document.cookie = timezoneCookie(SAVED_TIMEZONE_COOKIE, timeZone, { secure: false });
}

function cookieZone(name: string): string | null {
    return readTimezoneCookie(name, document.cookie);
}

describe('the time zone of the page', () => {
    beforeEach(() => {
        refresh.mockReset();
        forgetZones();
        vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
            timeZone: 'America/New_York',
        } as Intl.ResolvedDateTimeFormatOptions);
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        forgetZones();
    });

    it('is the zone chosen in Settings, for every way a page writes a time', () => {
        saveZone('Asia/Tokyo');
        render(<Page serverZone="Asia/Tokyo" />);
        const tokyo = 'Dec 28, 2026, 9:00 AM';
        expect(shownTimes()).toEqual([tokyo, tokyo]);
    });

    it('is the zone of the browser on a first visit, when the server had only UTC', () => {
        render(<Page serverZone="UTC" />);
        const newYork = 'Dec 27, 2026, 7:00 PM';
        expect(shownTimes()).toEqual([newYork, newYork]);
    });

    it('renders the page once more on a device that did not know the chosen zone yet', () => {
        const { rerender } = render(
            <Page serverZone="America/New_York">
                <SavedTimeZone timeZone="Asia/Tokyo" />
            </Page>,
        );
        expect(cookieZone(SAVED_TIMEZONE_COOKIE)).toBe('Asia/Tokyo');
        expect(refresh).toHaveBeenCalledTimes(1);

        rerender(
            <Page serverZone="Asia/Tokyo">
                <SavedTimeZone timeZone="Asia/Tokyo" />
            </Page>,
        );
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(shownTimes()).toEqual(['Dec 28, 2026, 9:00 AM', 'Dec 28, 2026, 9:00 AM']);
    });

    it('forgets the zone of the person who used this browser before', () => {
        saveZone('Asia/Tokyo');
        render(
            <Page serverZone="Asia/Tokyo">
                <SavedTimeZone timeZone={null} />
            </Page>,
        );
        expect(cookieZone(SAVED_TIMEZONE_COOKIE)).toBeNull();
        expect(cookieZone(BROWSER_TIMEZONE_COOKIE)).toBe('America/New_York');
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the known zone when the account does not answer', () => {
        saveZone('Asia/Tokyo');
        render(
            <Page serverZone="Asia/Tokyo">
                <SavedTimeZone timeZone={undefined} />
            </Page>,
        );
        expect(cookieZone(SAVED_TIMEZONE_COOKIE)).toBe('Asia/Tokyo');
        expect(refresh).not.toHaveBeenCalled();
    });
});
