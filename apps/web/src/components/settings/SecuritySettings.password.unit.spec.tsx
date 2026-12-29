import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PasswordState } from '@/lib/auth/password-state';

const mocks = vi.hoisted(() => ({ sendMyPasswordLink: vi.fn(), toastError: vi.fn() }));

vi.mock('next-intl', async () => {
    const { enUseTranslations } = await import('@/lib/auth/__tests__/en-messages');
    return { useTranslations: enUseTranslations };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: mocks.toastError } }));
vi.mock('@/app/actions/password-link', () => ({ sendMyPasswordLink: mocks.sendMyPasswordLink }));
vi.mock('@/app/actions/settings', () => ({ updatePassword: vi.fn() }));
vi.mock('@/components/settings/ConnectedIdentitiesCard', () => ({
    ConnectedIdentitiesCard: () => null,
}));
vi.mock('@/components/settings/SignedInPlacesCard', () => ({ SignedInPlacesCard: () => null }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { SecuritySettings } from './SecuritySettings';

const MARIE = { id: 'u-1', username: 'marie', email: 'marie@example.com' };

function renderSettings(passwordState: PasswordState) {
    return render(<SecuritySettings user={MARIE} sessions={null} passwordState={passwordState} />);
}

describe('the password part of the security settings', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.sendMyPasswordLink.mockResolvedValue({ success: true, email: MARIE.email });
    });
    afterEach(cleanup);

    it('keeps the form for an account with a password', () => {
        renderSettings('set');

        expect(screen.getByRole('button', { name: 'Update Password' })).toBeInTheDocument();
        expect(screen.queryByTestId('first-password')).toBeNull();
    });

    it('mails a link instead when there is no password to change', async () => {
        renderSettings('missing');

        expect(screen.queryByRole('button', { name: 'Update Password' })).toBeNull();
        expect(screen.getByText(/has no password/)).toHaveTextContent(MARIE.email);
        fireEvent.click(screen.getByRole('button', { name: 'Send me a link' }));

        expect(await screen.findByText(/on its way to marie@example.com/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Send it again' })).toBeInTheDocument();
    });

    it('says when the link could not be sent and leaves the button', async () => {
        mocks.sendMyPasswordLink.mockResolvedValue({ success: false, error: 'Not sent' });
        renderSettings('missing');

        fireEvent.click(screen.getByRole('button', { name: 'Send me a link' }));

        await vi.waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith('Not sent'));
        expect(screen.getByRole('button', { name: 'Send me a link' })).toBeInTheDocument();
    });

    it('keeps the page and the button when the connection is lost', async () => {
        mocks.sendMyPasswordLink.mockRejectedValue(new TypeError('Failed to fetch'));
        renderSettings('missing');

        fireEvent.click(screen.getByRole('button', { name: 'Send me a link' }));

        const tryAgain = expect.stringMatching(/try again/i);
        await vi.waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(tryAgain));
        expect(await screen.findByRole('button', { name: 'Send me a link' })).toBeEnabled();
    });

    it('sends a temporary account to the page where it is saved', () => {
        renderSettings('temporary');

        expect(screen.getByRole('link', { name: 'Save my account' })).toHaveAttribute(
            'href',
            '/save-account',
        );
        expect(screen.queryByRole('button', { name: 'Send me a link' })).toBeNull();
    });

    it('offers a demo account nothing', () => {
        renderSettings('demo');

        expect(screen.getByText('This is a demo account. It has no password.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Send me a link' })).toBeNull();
    });
});
