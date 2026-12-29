import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';

vi.mock('@/app/actions/settings', () => ({ updatePassword: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('./PasswordLink', () => ({ PasswordLink: () => null }));

import { ChangePasswordForm } from './ChangePasswordForm';

describe('ChangePasswordForm', () => {
    it('keeps the rule of the new password under the field, where a phone shows all of it', () => {
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <ChangePasswordForm />
            </NextIntlClientProvider>,
        );

        const newPassword = screen.getByLabelText('New Password');
        expect(newPassword).toHaveAttribute('placeholder', 'Enter new password');
        expect(newPassword).toHaveAccessibleDescription('At least 8 characters');
        expect(screen.getByLabelText('Current Password')).not.toHaveAttribute('aria-describedby');
    });
});
