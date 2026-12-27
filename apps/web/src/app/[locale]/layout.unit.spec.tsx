import type { ReactNode } from 'react';
import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./globals.css', () => ({}));
vi.mock('next/navigation', () => ({ notFound: vi.fn() }));
vi.mock('next-intl', async (importOriginal) => ({
    ...(await importOriginal<typeof import('next-intl')>()),
    NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('sonner', () => ({ Toaster: () => null }));
vi.mock('@/components/ui/top-loader', () => ({ TopLoader: () => null }));
vi.mock('@/components/posthog/PostHogProvider', () => ({
    PostHogProvider: ({ children }: { children: ReactNode }) => children,
}));

import RootLayout from './layout';

interface Visitor {
    storedTheme?: string;
    darkDevice: boolean;
}

function layoutOfPage() {
    return RootLayout({
        children: <main>Works</main>,
        params: Promise.resolve({ locale: 'en' }),
    });
}

function openInBrowser(html: string, { storedTheme, darkDevice }: Visitor) {
    return new JSDOM(`<!DOCTYPE html>${html}`, {
        url: 'https://app.example.com/',
        runScripts: 'dangerously',
        beforeParse(page) {
            if (storedTheme) page.localStorage.setItem('theme', storedTheme);
            page.matchMedia = ((query: string) => ({
                matches: darkDevice && query === '(prefers-color-scheme: dark)',
            })) as typeof page.matchMedia;
        },
    }).window;
}

function themeOf(page: Document): string {
    const isDark = page.documentElement.classList.contains('dark');
    return isDark ? 'dark' : 'light';
}

/** The theme when the browser starts the body, with nothing of the app's bundles loaded. */
async function themeAtFirstPaint(visitor: Visitor): Promise<string> {
    const html = renderToString(await layoutOfPage());
    const [head] = html.split('<body');
    const { document: page } = openInBrowser(`${head}<body></body></html>`, visitor);
    return themeOf(page);
}

describe('RootLayout: the theme before the bundles are there', () => {
    it('is dark for somebody who picked dark', async () => {
        const theme = await themeAtFirstPaint({ storedTheme: 'dark', darkDevice: false });
        expect(theme).toBe('dark');
    });

    it('is dark for "system" on a dark device', async () => {
        expect(await themeAtFirstPaint({ darkDevice: true })).toBe('dark');
    });

    it('stays light for "system" on a light device', async () => {
        expect(await themeAtFirstPaint({ darkDevice: false })).toBe('light');
    });

    it('stays light for somebody who picked light on a dark device', async () => {
        const theme = await themeAtFirstPaint({ storedTheme: 'light', darkDevice: true });
        expect(theme).toBe('light');
    });

    it('keeps the dark theme when React takes the page over, and React has nothing to report', async () => {
        const reportedError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const onRecoverableError = vi.fn();
        const layout = await layoutOfPage();
        const { document: page } = openInBrowser(renderToString(layout), {
            storedTheme: 'dark',
            darkDevice: false,
        });

        await act(async () => {
            hydrateRoot(page, layout, { onRecoverableError });
        });

        expect(themeOf(page)).toBe('dark');
        expect(onRecoverableError).not.toHaveBeenCalled();
        expect(reportedError).not.toHaveBeenCalled();
        reportedError.mockRestore();
    });
});
