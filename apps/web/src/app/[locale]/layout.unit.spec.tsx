import type { ComponentProps, ReactNode } from 'react';
import { act } from '@testing-library/react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./globals.css', () => ({}));
vi.mock('next/navigation', () => ({ notFound: vi.fn() }));
vi.mock('next-intl', async (importOriginal) => {
    const original = await importOriginal<typeof import('next-intl')>();
    const Provider = original.NextIntlClientProvider;
    type ProviderProps = ComponentProps<typeof Provider>;
    return {
        ...original,
        // On a page the server hands the language and the time zone to the provider
        NextIntlClientProvider: (props: ProviderProps) => (
            <Provider locale="en" timeZone="UTC" {...props} />
        ),
    };
});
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

/** The page when a browser starts to draw its body: the scripts in the head ran, no bundle did. */
function openPage(html: string, { storedTheme, darkDevice }: Visitor): Document {
    if (storedTheme) window.localStorage.setItem('theme', storedTheme);
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: darkDevice && query === '(prefers-color-scheme: dark)',
    }));
    const page = new DOMParser().parseFromString(`<!DOCTYPE html>${html}`, 'text/html');
    for (const script of page.head.querySelectorAll('script:not([src])')) {
        new Function('document', script.textContent ?? '')(page);
    }
    return page;
}

function themeOf(page: Document): string {
    const isDark = page.documentElement.classList.contains('dark');
    return isDark ? 'dark' : 'light';
}

async function themeAtFirstPaint(visitor: Visitor): Promise<string> {
    const html = renderToString(await layoutOfPage());
    return themeOf(openPage(html, visitor));
}

describe('RootLayout: the theme before the bundles are there', () => {
    afterEach(() => {
        document.documentElement.classList.remove('dark');
        window.localStorage.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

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
        const page = openPage(renderToString(layout), { storedTheme: 'dark', darkDevice: false });

        await act(async () => {
            hydrateRoot(page, layout, { onRecoverableError });
        });

        expect(themeOf(page)).toBe('dark');
        expect(onRecoverableError).not.toHaveBeenCalled();
        expect(reportedError).not.toHaveBeenCalled();
    });

    it('is dark when React draws the page itself, as for "Page not found"', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        window.localStorage.setItem('theme', 'dark');
        const root = createRoot(document);

        await act(async () => {
            root.render(await layoutOfPage());
        });

        expect(themeOf(document)).toBe('dark');
        await act(async () => root.unmount());
    });
});
