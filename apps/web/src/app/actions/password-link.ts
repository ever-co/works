'use server';

import { getTranslations } from 'next-intl/server';
import { authAPI } from '@/lib/api/auth';
import { forgotPassword } from './auth';

export type PasswordLinkResult =
    { success: true; email: string } | { success: false; error: string };

/**
 * Mails the signed-in person the same link as "Forgot password?". The address comes from the
 * account, never from the page, and the link proves that the mailbox is theirs: an open session
 * alone never sets a password.
 */
export async function sendMyPasswordLink(): Promise<PasswordLinkResult> {
    try {
        const { email } = await authAPI.getFreshProfile();
        const sent = await forgotPassword(email);
        if (sent.success) return { success: true, email };
    } catch (error) {
        console.error('The password link could not be sent:', error);
    }

    const t = await getTranslations('api.errors');
    return { success: false, error: t('forgotPasswordFailed') };
}
