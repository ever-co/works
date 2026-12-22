import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { EmailAddress, EmailAddressDirection } from '@/lib/api/email-addresses';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const mocks = vi.hoisted(() => ({
    createAddress: vi.fn(),
    sendVerification: vi.fn(),
    toastSuccess: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess, error: vi.fn() } }));
vi.mock('@/app/actions/email-addresses', () => ({
    createEmailAddressAction: mocks.createAddress,
    sendEmailAddressVerificationAction: mocks.sendVerification,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { AddEmailAddressWizard } from './AddEmailAddressWizard';

/**
 * The add-address wizard was English on every page: its title, steps, choices, fields, buttons,
 * the confirmation step and the toast now follow the page's language.
 */

function created(direction: EmailAddressDirection): EmailAddress {
    return {
        id: 'addr-1',
        userId: 'user-1',
        address: 'agents@example.com',
        direction,
        pluginId: 'postmark',
        providerSettings: {},
        verified: false,
        defaultForReplies: false,
        disabledAt: null,
        createdAt: '2026-12-21T10:00:00.000Z',
        updatedAt: '2026-12-21T10:00:00.000Z',
    };
}

function renderIn(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <AddEmailAddressWizard
                open
                onClose={vi.fn()}
                onCreated={vi.fn()}
                apiOrigin="https://api.example.com"
            />
        </NextIntlClientProvider>,
    );
}

function choose(name: string, value: string) {
    const input = document.querySelector(`input[name="${name}"][value="${value}"]`);
    if (!input) throw new Error(`no ${value} choice`);
    fireEvent.click(input);
}

function reachProviderStep(direction: EmailAddressDirection, next: string) {
    choose('email-direction', direction);
    fireEvent.click(screen.getByRole('button', { name: next }));
}

function reachAddressStep(direction: EmailAddressDirection, next: string, provider = 'postmark') {
    reachProviderStep(direction, next);
    choose('email-provider', provider);
    fireEvent.click(screen.getByRole('button', { name: next }));
}

function addAddress(label: string) {
    fireEvent.change(screen.getByRole('textbox', { name: /E-Mail-Adresse|Email address/ }), {
        target: { value: 'agents@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: label }));
}

describe('AddEmailAddressWizard in the page language', () => {
    beforeEach(() => vi.clearAllMocks());
    afterEach(() => cleanup());

    it('asks what the address is for in German', () => {
        renderIn('de');

        expect(screen.getByText('E-Mail-Adresse hinzufügen')).toBeTruthy();
        expect(screen.getByText('Schritt 1 von 4')).toBeTruthy();
        expect(screen.getByText('Wofür ist diese Adresse?')).toBeTruthy();
        expect(screen.getByText('Senden und empfangen')).toBeTruthy();
        expect(screen.getByText('E-Mails an diese Adresse erreichen einen Agenten.')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Weiter' })).toBeTruthy();
    });

    it('labels the address fields and the webhook note in German', () => {
        renderIn('de');
        reachAddressStep('both', 'Weiter');

        expect(screen.getByText('Schritt 3 von 4')).toBeTruthy();
        expect(screen.getByPlaceholderText('agents@ihre-domain.com')).toBeTruthy();
        expect(screen.getByText('Absendername (optional)')).toBeTruthy();
        expect(screen.getByText('Als Standardadresse für Antworten verwenden')).toBeTruthy();
        expect(
            screen.getByText('Registrieren Sie diesen eingehenden Webhook bei Postmark:'),
        ).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Zurück' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Adresse hinzufügen' })).toBeTruthy();
    });

    it('refuses an address that is not one, in German', () => {
        renderIn('de');
        reachAddressStep('outbound', 'Weiter');
        fireEvent.change(screen.getByRole('textbox', { name: 'E-Mail-Adresse' }), {
            target: { value: 'agents' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Adresse hinzufügen' }));

        expect(screen.getByRole('alert').textContent).toBe(
            'Geben Sie eine gültige E-Mail-Adresse ein.',
        );
        expect(mocks.createAddress).not.toHaveBeenCalled();
    });

    it('sends the confirmation email from the last step in German', async () => {
        mocks.createAddress.mockResolvedValue({ success: true, data: created('outbound') });
        mocks.sendVerification.mockResolvedValue({
            success: true,
            data: { sent: true, alreadyVerified: false },
        });
        renderIn('de');
        reachAddressStep('outbound', 'Weiter');
        addAddress('Adresse hinzufügen');

        await screen.findByText('Schritt 4 von 4');
        await screen.findByRole('button', { name: 'Später' });
        expect(screen.getByText('agents@example.com').tagName).toBe('STRONG');
        expect(screen.getByText(/wurde hinzugefügt\./)).toBeTruthy();
        expect(screen.getByText(/Bevor Agenten von ihr senden können/)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Später' })).toBeTruthy();

        fireEvent.click(await screen.findByRole('button', { name: 'Bestätigungs-E-Mail senden' }));

        await waitFor(() =>
            expect(mocks.toastSuccess).toHaveBeenCalledWith(
                'Bestätigungs-E-Mail an agents@example.com gesendet',
            ),
        );
        const sent = await screen.findByText(/Wir haben einen Bestätigungslink/);
        expect(sent.textContent).toContain('„Confirm this address“');
        expect(screen.getByRole('button', { name: 'Fertig' })).toBeTruthy();
    });

    it('tells a receiving address it needs no confirmation, in German', async () => {
        mocks.createAddress.mockResolvedValue({ success: true, data: created('inbound') });
        renderIn('de');
        reachAddressStep('inbound', 'Weiter');
        addAddress('Adresse hinzufügen');

        expect(await screen.findByText(/Für den Empfang ist keine Bestätigung nötig/)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Fertig' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Bestätigungs-E-Mail senden' })).toBeNull();
    });

    it('keeps the English wizard as it was', async () => {
        mocks.createAddress.mockResolvedValue({ success: true, data: created('outbound') });
        mocks.sendVerification.mockResolvedValue({
            success: true,
            data: { sent: true, alreadyVerified: false },
        });
        renderIn('en');

        expect(screen.getByText('Add an email address')).toBeTruthy();
        expect(screen.getByText('Step 1 of 4')).toBeTruthy();
        reachAddressStep('outbound', 'Next');
        addAddress('Add address');
        await screen.findByText('Step 4 of 4');
        fireEvent.click(await screen.findByRole('button', { name: 'Send confirmation email' }));

        await waitFor(() =>
            expect(mocks.toastSuccess).toHaveBeenCalledWith(
                'Confirmation email sent to agents@example.com',
            ),
        );
        const sent = await screen.findByText(/We emailed a confirmation link/);
        expect(sent.textContent).toBe(
            'We emailed a confirmation link to agents@example.com. Open it and click “Confirm this address”. Agents can send from it once it is confirmed. The link works for 24 hours.',
        );
    });

    it('names the providers that can receive in German', () => {
        renderIn('de');
        reachProviderStep('inbound', 'Weiter');

        expect(
            screen.getByText(
                'Nur Postmark, Mailgun und Ever Email Router können E-Mails empfangen. Das Plugin des gewählten Anbieters muss unter Einstellungen → Plugins aktiviert und eingerichtet sein.',
            ),
        ).toBeTruthy();
    });

    it('names the providers that can send and receive in German', () => {
        renderIn('de');
        reachProviderStep('both', 'Weiter');

        expect(
            screen.getByText(/^Nur Postmark und Mailgun können E-Mails senden und empfangen\./),
        ).toBeTruthy();
    });

    it('explains how Postmark signs its webhook in German', () => {
        renderIn('de');
        reachAddressStep('inbound', 'Weiter');

        expect(
            screen.getByText(
                'Setzen Sie im Postmark-Plugin das Feld „Inbound webhook secret“ (Einstellungen → Plugins) und registrieren Sie die URL damit als Basic-Auth: https://postmark:<secret>@…',
            ),
        ).toBeTruthy();
    });

    it('explains the shared router in French', () => {
        renderIn('fr');
        reachAddressStep('inbound', 'Suivant', 'ever-email-router');

        expect(
            screen.getByText(/^Utilisez une adresse du domaine du routeur : @ever\.email/),
        ).toBeTruthy();
    });

    it('keeps the English provider notes as they were', () => {
        renderIn('en');
        reachAddressStep('inbound', 'Next', 'mailgun');

        expect(
            screen.getByText(
                'Set the Mailgun plugin\'s "Webhook signing key" (Settings → Plugins) and point a Mailgun route\'s forward() at the URL.',
            ),
        ).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Back' }));
        choose('email-provider', 'postmark');
        fireEvent.click(screen.getByRole('button', { name: 'Next' }));

        expect(
            screen.getByText(
                'Set the Postmark plugin\'s "Inbound webhook secret" (Settings → Plugins) and register the URL with it as Basic auth: https://postmark:<secret>@…',
            ),
        ).toBeTruthy();
    });
});
