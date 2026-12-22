import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { previewMock } = vi.hoisted(() => ({ previewMock: vi.fn() }));

vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({ locale: 'de', messages: localeMessages('de'), namespace } as never),
    };
});
vi.mock('@/lib/api/claim', () => ({ claimAPI: { preview: previewMock } }));
vi.mock('@/components/claim/ClaimForm', () => ({ ClaimForm: () => null }));

import ClaimPage, { generateMetadata } from './page';

/**
 * The claim page reads its texts from the bundle: a German page shows a German heading, sign-in
 * hint, role, source link, expiry and unavailable state instead of the English written in the code.
 */

const OWNER_CLAIM = {
    workName: 'Awesome Go',
    role: 'owner-claim',
    expiresAt: '2026-12-31T00:00:00.000Z',
    expectedProviderUsername: 'bob',
    sourceUrl: 'https://github.com/example-owner/awesome-go',
};

async function renderPage() {
    const page = await ClaimPage({ params: Promise.resolve({ token: 'tok-1' }) });
    return render(page);
}

describe('ClaimPage strings', () => {
    beforeEach(() => {
        previewMock.mockReset();
    });

    afterEach(() => cleanup());

    it('titles the tab in the page language', async () => {
        const metadata = await generateMetadata();

        expect(metadata.title).toBe('Einladung einlösen');
    });

    it('shows an owner-claim with its sign-in hint, source link and expiry', async () => {
        previewMock.mockResolvedValue(OWNER_CLAIM);

        await renderPage();

        expect(
            screen.getByRole('heading', { name: 'Eigentümerschaft von Awesome Go übernehmen' }),
        ).toBeInTheDocument();
        const hint = screen.getByText(/Melden Sie sich zum Annehmen mit dem Konto an/);
        expect(hint.textContent).toBe(
            'Melden Sie sich zum Annehmen mit dem Konto an, das mit @bob verknüpft ist.',
        );
        expect(screen.getByText('@bob')).toHaveClass('font-medium');
        const link = screen.getByRole('link', {
            name: 'https://github.com/example-owner/awesome-go',
        });
        expect(link).toHaveAttribute('href', 'https://github.com/example-owner/awesome-go');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link.parentElement?.textContent).toBe(
            'Upstream: https://github.com/example-owner/awesome-go',
        );
        expect(screen.getByText(/^Läuft ab am /)).toBeInTheDocument();
    });

    it('shows the role an invitation gives when no account is expected', async () => {
        previewMock.mockResolvedValue({
            workName: 'Awesome Go',
            role: 'editor',
            expiresAt: '2026-12-31T00:00:00.000Z',
        });

        await renderPage();

        expect(
            screen.getByRole('heading', { name: 'Sie wurden zu Awesome Go eingeladen' }),
        ).toBeInTheDocument();
        const role = screen.getByText('editor');
        expect(role).toHaveClass('font-medium');
        expect(role.parentElement?.textContent).toBe('Rolle nach der Annahme: editor');
    });

    it('explains why an invitation is unavailable', async () => {
        previewMock.mockRejectedValue(new Error('invitation_expired'));

        await renderPage();

        expect(
            screen.getByRole('heading', { name: 'Einladung nicht verfügbar' }),
        ).toBeInTheDocument();
        expect(screen.getByText('Diese Einladung ist abgelaufen.')).toBeInTheDocument();
    });

    it('shows the generic message for an unknown failure, never the raw error', async () => {
        previewMock.mockRejectedValue(new Error('relation "work" does not exist'));

        await renderPage();

        expect(
            screen.getByText(
                'Wir konnten diese Einladung nicht laden. Öffnen Sie den Link später erneut.',
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText(/relation/)).toBeNull();
    });
});
