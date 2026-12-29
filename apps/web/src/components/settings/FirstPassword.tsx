'use client';

import { useTranslations } from 'next-intl';
import { Lock } from 'lucide-react';
import { PasswordLink } from '@/components/settings/PasswordLink';
import { Link } from '@/i18n/navigation';
import type { PasswordState } from '@/lib/auth/password-state';
import { ROUTES } from '@/lib/constants';

interface FirstPasswordProps {
    state: Exclude<PasswordState, 'set'>;
    email: string;
}

/** In place of the change password form, for an account that has no password to change. */
export function FirstPassword({ state, email }: FirstPasswordProps) {
    const t = useTranslations('dashboard.settings.security.firstPassword');
    const tAccount = useTranslations('anonymousAccount.required');

    return (
        <div className="space-y-4" data-testid="first-password">
            <div className="flex items-center gap-2">
                <Lock
                    className="w-5 h-5 text-text-muted dark:text-text-muted-dark"
                    aria-hidden="true"
                />
                <h3 className="text-lg font-medium text-text dark:text-text-dark">{t('title')}</h3>
            </div>

            <div className="space-y-2 ps-7">
                {state === 'missing' ? <PasswordLink text={t('missing', { email })} /> : null}
                {state === 'temporary' ? (
                    <>
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {t('temporary')}
                        </p>
                        <Link
                            href={ROUTES.SAVE_ACCOUNT}
                            className="text-sm font-medium text-primary hover:text-primary-hover"
                        >
                            {tAccount('save')}
                        </Link>
                    </>
                ) : null}
                {state === 'demo' ? (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('demo')}</p>
                ) : null}
            </div>
        </div>
    );
}
