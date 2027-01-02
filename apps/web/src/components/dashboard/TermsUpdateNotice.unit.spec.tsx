import type { Dispatch } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

const actions = vi.hoisted(() => ({ acceptTerms: vi.fn(), markTermsNoticeSeen: vi.fn() }));
vi.mock('@/app/actions/terms-notice', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import type { PendingTermsDocument, PendingTermsNotice } from '@/lib/api/terms';
import { TermsUpdateNotice } from './TermsUpdateNotice';

const NOTICE: PendingTermsDocument = {
    documentId: 'tos:ever-works',
    version: '1.2.0',
    sha256: 'a'.repeat(64),
    locale: 'en',
    url: '/tos',
    changesUrl: 'https://example.com/terms/what-changes',
    firstSeenAt: null,
    appliesFrom: '2027-02-09',
};
const DAY = 24 * 60 * 60 * 1000;

/** Stands in for the browser's report of how much of the title is on the screen. */
let reportVisible: Dispatch<number>;
let observed: number;
/** What the browser finds at the place of the title: the title, or a dialog over it. */
let isUnderDialog: boolean;

class FakeIntersectionObserver {
    constructor(callback: Dispatch<{ intersectionRatio: number }[]>) {
        reportVisible = (intersectionRatio) => {
            callback([{ intersectionRatio }]);
        };
    }
    observe() {
        observed += 1;
    }
    disconnect = vi.fn();
}

function show(notice: PendingTermsNotice = NOTICE, userId = 'marie') {
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="America/Los_Angeles">
            <input aria-label="Search" />
            <main id="main-content">
                <TermsUpdateNotice notice={notice} userId={userId} />
            </main>
        </NextIntlClientProvider>,
    );
}

const title = () => screen.queryByRole('heading', { name: 'Our Terms of Service have changed' });
const button = (name: string) => screen.getByRole('button', { name });

describe('TermsUpdateNotice', () => {
    beforeEach(() => {
        window.localStorage.clear();
        observed = 0;
        isUnderDialog = false;
        document.elementFromPoint = () => (isUnderDialog ? document.body : title());
        actions.acceptTerms.mockReset().mockResolvedValue({ success: true });
        actions.markTermsNoticeSeen.mockReset().mockResolvedValue(null);
        vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('shows nothing when there is nothing to tell', () => {
        show(null);

        expect(screen.getByRole('main')).toBeEmptyDOMElement();
    });

    it('names the day the new Terms apply, the same in every time zone, and links both pages', () => {
        show();

        expect(title()).toBeTruthy();
        expect(screen.getByText(/or until February 9, 2027\.$/)).toBeTruthy();
        const read = screen.getByRole('link', { name: /Read the new Terms/ });
        expect(new URL(read.getAttribute('href') ?? '').pathname).toBe('/tos');
        const changes = screen.getByRole('link', { name: /What changes/ });
        expect(changes.getAttribute('href')).toBe(NOTICE.changesUrl);
    });

    describe('accepting', () => {
        it('records exactly the document that was announced, then ends the notice', async () => {
            show();
            fireEvent.click(button('Accept'));

            await waitFor(() => expect(title()).toBeNull());
            expect(actions.acceptTerms).toHaveBeenCalledTimes(1);
            expect(actions.acceptTerms.mock.calls[0][0]).toMatchObject({
                documentId: NOTICE.documentId,
                version: NOTICE.version,
                sha256: NOTICE.sha256,
                locale: NOTICE.locale,
            });
        });

        it('cannot be pressed twice while it is being recorded', async () => {
            const answer = Promise.withResolvers<{ success: boolean }>();
            actions.acceptTerms.mockReturnValue(answer.promise);
            show();
            fireEvent.click(button('Accept'));

            const waiting = await screen.findByRole('button', { name: 'Accepting…' });
            expect(waiting.hasAttribute('disabled')).toBe(true);
            answer.resolve({ success: true });
            await waitFor(() => expect(title()).toBeNull());
        });

        it.each([
            ['the API refuses', () => actions.acceptTerms.mockResolvedValue({ success: false })],
            [
                'the connection is lost',
                () => actions.acceptTerms.mockRejectedValue(new Error('offline')),
            ],
        ])('stays and says so when %s, and can be tried again', async (_label, arrange) => {
            arrange();
            show();
            fireEvent.click(button('Accept'));

            await screen.findByText('We could not record your acceptance. Please try again.');
            actions.acceptTerms.mockResolvedValue({ success: true });
            // The line about the failure can be drawn just before the button is back
            fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
            await waitFor(() => expect(title()).toBeNull());
        });
    });

    describe('later', () => {
        it('hides the notice for three days without accepting', () => {
            vi.useFakeTimers({ now: Date.parse('2027-01-10T09:00:00.000Z'), toFake: ['Date'] });
            show();
            fireEvent.click(button('Later'));
            expect(title()).toBeNull();
            expect(actions.acceptTerms).not.toHaveBeenCalled();

            cleanup();
            vi.setSystemTime(Date.now() + 3 * DAY - 1000);
            show();
            expect(title()).toBeNull();

            cleanup();
            vi.setSystemTime(Date.now() + 1000);
            show();
            expect(title()).toBeTruthy();
        });

        it('covers neither another person nor a newer version', () => {
            show();
            fireEvent.click(button('Later'));

            cleanup();
            show(NOTICE, 'tomas');
            expect(title()).toBeTruthy();

            cleanup();
            show({ ...NOTICE, version: '1.3.0' });
            expect(title()).toBeTruthy();
        });
    });

    describe('the focus', () => {
        it.each(['Accept', 'Later'])('stays in the page after %s', async (name) => {
            show();
            button(name).focus();
            fireEvent.click(button(name));
            await waitFor(() => expect(title()).toBeNull());

            const page = screen.getByRole('main');
            expect(document.activeElement).toBe(page);
            screen.getByRole('textbox', { name: 'Search' }).focus();
            expect(page.hasAttribute('tabindex')).toBe(false);
        });

        it('is left alone when the person moved on while it was recorded', async () => {
            const answer = Promise.withResolvers<{ success: boolean }>();
            actions.acceptTerms.mockReturnValue(answer.promise);
            show();
            fireEvent.click(button('Accept'));
            const search = screen.getByRole('textbox', { name: 'Search' });
            search.focus();

            answer.resolve({ success: true });
            await waitFor(() => expect(title()).toBeNull());
            expect(document.activeElement).toBe(search);
        });
    });

    describe('the first time it is seen', () => {
        it('is reported once the title is on the screen, not when it is only rendered', () => {
            show();
            expect(observed).toBe(1);
            reportVisible(0.2);
            expect(actions.markTermsNoticeSeen).not.toHaveBeenCalled();

            reportVisible(1);
            expect(actions.markTermsNoticeSeen).toHaveBeenCalledWith({
                documentId: NOTICE.documentId,
                version: NOTICE.version,
            });
        });

        it('names the day on file from then on, counted from when it was looked at', async () => {
            actions.markTermsNoticeSeen.mockResolvedValue('2027-02-13');
            show();
            reportVisible(1);

            expect(await screen.findByText(/or until February 13, 2027\.$/)).toBeTruthy();
        });

        it('keeps the day of the page load when the report is lost', async () => {
            show();
            await act(async () => reportVisible(1));

            expect(screen.getByText(/or until February 9, 2027\.$/)).toBeTruthy();
        });

        it('waits until a dialog over the page is closed', () => {
            vi.useFakeTimers();
            isUnderDialog = true;
            show();
            reportVisible(1);
            vi.advanceTimersByTime(60_000);
            expect(actions.markTermsNoticeSeen).not.toHaveBeenCalled();

            isUnderDialog = false;
            vi.advanceTimersByTime(1000);
            expect(actions.markTermsNoticeSeen).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(60_000);
            expect(actions.markTermsNoticeSeen).toHaveBeenCalledTimes(1);
        });

        it('stops waiting when the notice goes away', () => {
            vi.useFakeTimers();
            isUnderDialog = true;
            const { unmount } = show();
            reportVisible(1);
            unmount();
            isUnderDialog = false;
            vi.advanceTimersByTime(60_000);

            expect(actions.markTermsNoticeSeen).not.toHaveBeenCalled();
        });

        it('is not reported again when it is on file', () => {
            show({ ...NOTICE, firstSeenAt: '2027-01-10T09:00:00.000Z' });

            expect(title()).toBeTruthy();
            expect(observed).toBe(0);
        });

        it('is not reported while the notice is put off', () => {
            show();
            fireEvent.click(button('Later'));
            cleanup();
            observed = 0;
            show();

            expect(observed).toBe(0);
        });
    });
});
