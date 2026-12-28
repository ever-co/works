'use client';

import { useTranslations } from 'next-intl';
import { ChangePasswordForm } from '@/components/settings/ChangePasswordForm';
import {
    ConnectedIdentitiesCard,
    type ConnectedIdentitiesCardProps,
} from '@/components/settings/ConnectedIdentitiesCard';
import { SignedInPlacesCard } from '@/components/settings/SignedInPlacesCard';
import { FirstPassword } from '@/components/settings/FirstPassword';
import type { AccountSessionList } from '@/lib/api/account-sessions';
import type { PasswordState } from '@/lib/auth/password-state';

interface SecuritySettingsProps {
    user: {
        id: string;
        username: string;
        email: string;
    };
    /**
     * APW-12 (Ever ID) — the Connected identities card's data, resolved by the
     * page on the server. Absent, the page renders exactly as it did before.
     */
    everId?: ConnectedIdentitiesCardProps;
    /** Where the person is signed in, `null` when it could not be read. */
    sessions: AccountSessionList | null;
    passwordState: PasswordState;
}

export function SecuritySettings({ user, everId, sessions, passwordState }: SecuritySettingsProps) {
    const t = useTranslations('dashboard.settings.security');

    return (
        <div className="space-y-8">
            <div>
                <h2 className="text-xl font-semibold text-text dark:text-text-dark mb-2">
                    {t('title')}
                </h2>
                <p className="text-text-muted dark:text-text-muted-dark text-sm">{t('subtitle')}</p>
            </div>

            {passwordState === 'set' ? (
                <ChangePasswordForm />
            ) : (
                <FirstPassword state={passwordState} email={user.email} />
            )}

            {/* APW-12 — Connected identities (renders nothing when there is nothing to show) */}
            {everId ? <ConnectedIdentitiesCard {...everId} /> : null}

            <SignedInPlacesCard sessions={sessions} />
        </div>
    );
}
