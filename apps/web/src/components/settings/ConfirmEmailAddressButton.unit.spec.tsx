import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { confirmEmailAddressAction } = vi.hoisted(() => ({ confirmEmailAddressAction: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/email-addresses', () => ({ confirmEmailAddressAction }));

import { ConfirmEmailAddressButton } from './ConfirmEmailAddressButton';

/** The button behind the link of a confirmation e-mail was in English on every page. */
describe('ConfirmEmailAddressButton', () => {
    beforeEach(() => {
        confirmEmailAddressAction.mockReset();
    });

    function confirm(): void {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <ConfirmEmailAddressButton token="token-1" />
            </NextIntlClientProvider>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Diese Adresse bestätigen' }));
    }

    it('says in German that the address is confirmed', async () => {
        confirmEmailAddressAction.mockResolvedValue({ success: true, data: { verified: true } });

        confirm();

        expect(await screen.findByTestId('email-address-verified')).toHaveTextContent(
            'Adresse bestätigt. Agenten können jetzt E-Mails von ihr senden.',
        );
    });

    it('sends to the settings page by the names its menu has', async () => {
        confirmEmailAddressAction.mockResolvedValue({ success: true, data: { verified: false } });

        confirm();

        expect(await screen.findByTestId('email-address-verify-invalid')).toHaveTextContent(
            'Senden Sie einen neuen unter Einstellungen → Integrationen → E-Mail-Adressen.',
        );
    });
});
