import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { previewMock } = vi.hoisted(() => ({ previewMock: vi.fn() }));

vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: (namespace: string) =>
            Promise.resolve(
                createTranslator({
                    locale: 'en',
                    messages: localeMessages('en'),
                    namespace,
                } as never),
            ),
    };
});
vi.mock('@/lib/api/claim', () => ({ claimAPI: { preview: previewMock } }));
vi.mock('@/components/claim/ClaimForm', () => ({ ClaimForm: () => null }));

import ClaimPage from './page';

/**
 * The light-mode secondary grey is too dark for the dark card (about 2.4:1), so every grey line
 * on the claim page also carries the dark-mode secondary text token.
 */

const SECONDARY_TEXT = '[class~="text-text-secondary"]';
const DARK_SECONDARY_TEXT = 'dark:text-text-secondary-dark';
const SOURCE_URL = 'https://github.com/example-owner/trail-guide';

async function renderPage() {
    const page = await ClaimPage({ params: Promise.resolve({ token: 'tok-1' }) });
    return render(page);
}

function expectDarkToken(element: Element | null) {
    expect(element).toHaveClass('text-text-secondary', DARK_SECONDARY_TEXT);
}

function expectEveryGreyLineDark(container: HTMLElement) {
    for (const line of container.querySelectorAll(SECONDARY_TEXT)) {
        expect(line).toHaveClass(DARK_SECONDARY_TEXT);
    }
}

describe('ClaimPage grey text in dark mode', () => {
    beforeEach(() => {
        previewMock.mockReset();
    });

    afterEach(() => {
        cleanup();
    });

    it('gives the sign-in hint, upstream line and expiry of an owner-claim the dark token', async () => {
        previewMock.mockResolvedValue({
            workName: 'Trail Guide',
            role: 'owner-claim',
            expiresAt: '2026-12-31T00:00:00.000Z',
            expectedProviderUsername: 'mara-lind',
            sourceUrl: SOURCE_URL,
        });

        const { container } = await renderPage();

        expectDarkToken(screen.getByText(/^Sign in with the account linked to/));
        expectDarkToken(screen.getByRole('link', { name: SOURCE_URL }).parentElement);
        expectDarkToken(screen.getByText(/^Expires /));
        expectEveryGreyLineDark(container);
    });

    it('gives the role line and expiry of an invitation the dark token', async () => {
        previewMock.mockResolvedValue({
            workName: 'Trail Guide',
            role: 'editor',
            expiresAt: '2026-12-31T00:00:00.000Z',
        });

        const { container } = await renderPage();

        expectDarkToken(screen.getByText('editor').parentElement);
        expectDarkToken(screen.getByText(/^Expires /));
        expectEveryGreyLineDark(container);
    });

    it('gives the reason an invitation is unavailable the dark token', async () => {
        previewMock.mockRejectedValue(new Error('invitation_expired'));

        const { container } = await renderPage();

        expectDarkToken(screen.getByText('This invitation has expired.'));
        expectEveryGreyLineDark(container);
    });
});
