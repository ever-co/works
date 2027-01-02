import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { previewMock, pageLocale } = vi.hoisted(() => ({
    previewMock: vi.fn(),
    pageLocale: { current: 'en' },
}));

vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: (namespace: string) =>
            Promise.resolve(
                createTranslator({
                    locale: pageLocale.current,
                    messages: localeMessages(pageLocale.current),
                    namespace,
                } as never),
            ),
    };
});
vi.mock('@/lib/api/claim', () => ({ claimAPI: { preview: previewMock } }));
vi.mock('@/components/claim/ClaimForm', () => ({ ClaimForm: () => null }));

import ClaimPage from './page';

/**
 * The expiry line is written in the page's language and names its time zone, instead of the
 * server's own language and zone.
 */

afterEach(() => {
    cleanup();
});

async function renderExpiryIn(locale: string): Promise<HTMLElement> {
    pageLocale.current = locale;
    previewMock.mockResolvedValue({
        workName: 'Trail Gear Guide',
        role: 'editor',
        expiresAt: '2026-12-31T23:30:00.000Z',
    });
    const page = await ClaimPage({ params: Promise.resolve({ token: 'tok-1', locale }) });
    render(page);
    return screen.getByText(/UTC/);
}

describe('ClaimPage expiry', () => {
    it('reads in English with the time zone on an English page', async () => {
        const expiry = await renderExpiryIn('en');

        expect(expiry.textContent).toMatch(/^Expires December 31, 2026/);
        expect(expiry.textContent).toContain('11:30');
    });

    it('reads in Arabic with the time zone on an Arabic page', async () => {
        const expiry = await renderExpiryIn('ar');

        expect(expiry.textContent).toContain('ديسمبر');
        expect(expiry.textContent).not.toContain('December');
    });

    it('falls back to the default language for a malformed locale instead of failing', async () => {
        pageLocale.current = 'en';
        previewMock.mockResolvedValue({
            workName: 'Trail Gear Guide',
            role: 'editor',
            expiresAt: '2026-12-31T23:30:00.000Z',
        });
        const page = await ClaimPage({
            params: Promise.resolve({ token: 'tok-1', locale: 'not a locale!' }),
        });
        render(page);

        expect(screen.getByText(/UTC/).textContent).toMatch(/^Expires December 31, 2026/);
    });
});
