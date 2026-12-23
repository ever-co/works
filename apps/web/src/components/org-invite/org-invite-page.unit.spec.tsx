import { render, screen } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { preview } = vi.hoisted(() => ({ preview: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/org-invite', () => ({
    acceptOrgInviteAction: vi.fn(),
    rememberOrgInviteAndGetAuthHref: vi.fn(),
}));
vi.mock('@/lib/api/org-invite', () => ({
    orgInviteAPI: { preview },
    classifyOrgInviteError: (error: Error) => error.message,
}));
vi.mock('next-intl/server', () => ({
    getLocale: () => Promise.resolve('de'),
    getTranslations: (namespace: 'orgInvite') =>
        Promise.resolve(
            createTranslator({ locale: 'de', messages: localeMessages('de'), namespace }),
        ),
}));

import OrgInvitePage, { generateMetadata } from '@/app/[locale]/org-invite/[token]/page';

/**
 * The page behind the link of an organization invitation. Its reader often has no account yet and
 * comes straight from an e-mail, so it speaks the language of the page from the title on.
 */
async function open(): Promise<void> {
    const page = await OrgInvitePage({ params: Promise.resolve({ token: 'a'.repeat(64) }) });
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {page}
        </NextIntlClientProvider>,
    );
}

describe('the organization invitation page', () => {
    beforeEach(() => {
        preview.mockReset();
    });

    it('invites in German and names the zone of the expiry', async () => {
        preview.mockResolvedValue({
            organizationName: 'Rezepte Nord',
            invitedEmailMasked: 'a***@example.com',
            expiresAt: '2026-12-31T23:30:00.000Z',
        });

        await open();

        const card = screen.getByTestId('org-invite-card');
        expect(card).toHaveTextContent('Sie wurden zu Rezepte Nord eingeladen');
        expect(card).toHaveTextContent('Diese Einladung ging an a***@example.com.');
        expect(card).toHaveTextContent('Läuft ab am 31. Dezember 2026 um 23:30 UTC');
        expect(card).not.toHaveTextContent(/invit(ed|ation)|Expires/);
    });

    it.each([
        ['invitation_expired', 'Diese Einladung ist abgelaufen'],
        ['invitation_revoked', 'Diese Einladung wurde zurückgezogen'],
        ['invitation_already_accepted', 'Diese Einladung wurde bereits verwendet'],
        ['invitation_not_found', 'Diese Einladung wurde nicht gefunden'],
        ['unknown', 'Diese Einladung ist nicht verfügbar'],
    ])('says in German why the link does not work: %s', async (reason, title) => {
        preview.mockRejectedValue(new Error(reason));

        await open();

        expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
        expect(screen.getByTestId('org-invite-error')).not.toHaveTextContent(/invitation/i);
    });

    it('has a German title', async () => {
        await expect(generateMetadata()).resolves.toEqual({ title: 'Einladung zur Organisation' });
    });
});
