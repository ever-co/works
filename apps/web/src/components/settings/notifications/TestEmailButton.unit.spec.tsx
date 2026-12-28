import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../messages/en.json';

const sendTestNotificationEmail = vi.fn();
vi.mock('@/app/actions/notification-preferences', () => ({
    sendTestNotificationEmail: () => sendTestNotificationEmail(),
}));

import { TestEmailButton } from './TestEmailButton';

const button = () => screen.getByRole('button') as HTMLButtonElement;

function renderButton() {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <TestEmailButton />
        </NextIntlClientProvider>,
    );
}

describe('TestEmailButton', () => {
    beforeEach(() => {
        cleanup();
        sendTestNotificationEmail.mockReset();
    });

    it('says which address to check', async () => {
        sendTestNotificationEmail.mockResolvedValue({ status: 'sent', address: 'lea@example.com' });
        renderButton();
        fireEvent.click(button());

        expect(await screen.findByText('Sent. Check lea@example.com.')).toBeTruthy();
        expect(sendTestNotificationEmail).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(button().disabled).toBe(false));
    });

    it('says the limit and when to try again', async () => {
        sendTestNotificationEmail.mockResolvedValue({ status: 'throttled', minutes: 9 });
        renderButton();
        fireEvent.click(button());

        expect(
            await screen.findByText(
                'You can send 3 test emails every 10 minutes. Try again in 9 minutes.',
            ),
        ).toBeTruthy();
    });

    it.each([
        ['refused', /mail service didn't accept/],
        ['address-unverified', /isn't verified yet/],
        ['not-configured', /isn't set up on this workspace/],
    ])('says why a test email did not leave: %s', async (reason, text) => {
        sendTestNotificationEmail.mockResolvedValue({ status: 'failed', reason });
        renderButton();
        fireEvent.click(button());

        expect(await screen.findByText(text)).toBeTruthy();
    });

    it('never leaves the button waiting when the page could not reach the server', async () => {
        sendTestNotificationEmail.mockRejectedValue(new Error('offline'));
        renderButton();
        fireEvent.click(button());

        expect(await screen.findByText(/the server had a problem/)).toBeTruthy();
        await waitFor(() => expect(button().disabled).toBe(false));
    });
});
