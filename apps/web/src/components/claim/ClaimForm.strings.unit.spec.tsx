import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ClaimAcceptResult, ClaimPreview } from '@/lib/api/claim';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ClaimForm } from './ClaimForm';

/**
 * ClaimForm reads its texts from the bundle: on a German page the accept button, the transfer
 * note, every outcome after accepting and the errors are German.
 */

const acceptClaim = vi.fn();

vi.mock('@/app/actions/claim', () => ({
    acceptClaim: (...args: unknown[]) => acceptClaim(...args),
}));
// `Button` imports the locale-aware `Link`, which needs the Next runtime.
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const OWNER_CLAIM: ClaimPreview = {
    workName: 'Awesome Go',
    role: 'owner-claim',
    expiresAt: '2026-12-31T00:00:00.000Z',
    expectedProviderUsername: 'bob',
};

const INVITE: ClaimPreview = {
    workName: 'Awesome Go',
    role: 'editor',
    expiresAt: '2026-12-31T00:00:00.000Z',
};

function accepted(over: Partial<ClaimAcceptResult> = {}): ClaimAcceptResult {
    return {
        invitationId: 'inv-1',
        workId: 'work-1',
        role: 'owner-claim',
        transferStatus: 'completed',
        ...over,
    };
}

function renderForm(preview: ClaimPreview) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <ClaimForm token="tok-1" preview={preview} />
        </NextIntlClientProvider>,
    );
}

describe('ClaimForm strings', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('labels an owner-claim and explains the transfer', () => {
        renderForm(OWNER_CLAIM);

        expect(
            screen.getByRole('button', { name: 'Annehmen und Übertragung starten' }),
        ).toBeInTheDocument();
        expect(
            screen.getByText(/^Mit der Annahme wird die Übertragung des Repositorys gestartet/),
        ).toBeInTheDocument();
    });

    it('shows a completed owner-claim with its kept repository and the way to the Work', async () => {
        acceptClaim.mockResolvedValue({
            ok: true,
            result: accepted({ repoTransfers: [{ repo: 'awesome-go-data', status: 'kept' }] }),
        });
        renderForm(OWNER_CLAIM);

        await userEvent.click(
            screen.getByRole('button', { name: 'Annehmen und Übertragung starten' }),
        );

        expect(await screen.findByText('Einladung angenommen')).toBeInTheDocument();
        expect(screen.getByText('Übertragung des Repositorys abgeschlossen.')).toBeInTheDocument();
        expect(
            screen.getByText('Dieses Repository wurde nicht übertragen und bleibt, wo es ist:'),
        ).toBeInTheDocument();
        expect(screen.getByRole('listitem').textContent).toBe(
            'awesome-go-data: Es wurde kein Grund angegeben.',
        );
        expect(screen.getByRole('link', { name: 'Zu Awesome Go →' })).toHaveAttribute(
            'href',
            '/works/work-1',
        );
    });

    it('shows a pending transfer with its link to the provider', async () => {
        acceptClaim.mockResolvedValue({
            ok: true,
            result: accepted({
                transferStatus: 'pending_recipient_acceptance',
                providerAcceptanceUrl: 'https://github.com/alice/awesome-go/invitations',
            }),
        });
        renderForm(OWNER_CLAIM);

        await userEvent.click(
            screen.getByRole('button', { name: 'Annehmen und Übertragung starten' }),
        );

        expect(
            await screen.findByText(/^Die Übertragung des Repositorys steht noch aus/),
        ).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Übertragungsseite öffnen →' })).toHaveAttribute(
            'href',
            'https://github.com/alice/awesome-go/invitations',
        );
    });

    it('links the Work an accepted invitation gives access to', async () => {
        acceptClaim.mockResolvedValue({
            ok: true,
            result: accepted({ role: 'editor', transferStatus: 'not_required' }),
        });
        renderForm(INVITE);

        await userEvent.click(screen.getByRole('button', { name: 'Einladung annehmen' }));

        const link = await screen.findByRole('link', { name: 'Awesome Go' });
        expect(link).toHaveAttribute('href', '/works/work-1');
        expect(link.parentElement?.textContent).toBe('Sie haben jetzt Zugriff auf Awesome Go.');
    });

    it('explains a refused claim in the page language, never with the raw error', async () => {
        acceptClaim.mockResolvedValueOnce({ ok: false, error: 'recipient_mismatch' });
        acceptClaim.mockResolvedValueOnce({
            ok: false,
            error: 'duplicate key value violates constraint',
        });
        renderForm(INVITE);
        const button = screen.getByRole('button', { name: 'Einladung annehmen' });

        await userEvent.click(button);
        expect(
            await screen.findByText(
                'Das angemeldete Konto stimmt nicht mit dem Empfänger dieser Einladung überein.',
            ),
        ).toBeInTheDocument();

        await userEvent.click(button);
        expect(
            await screen.findByText(
                'Die Einladung konnte nicht eingelöst werden. Bitte versuchen Sie es erneut.',
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText(/duplicate key/)).toBeNull();
    });
});
