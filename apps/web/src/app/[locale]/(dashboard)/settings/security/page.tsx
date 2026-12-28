import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { accountSessionsAPI, type AccountSessionList } from '@/lib/api/account-sessions';
import { requireFreshProfile } from '@/lib/auth/require-fresh-profile';
import { getEverIdSecuritySettings } from '@/lib/auth/ever-id-settings';
import { passwordStateOf } from '@/lib/auth/password-state';
import { SecuritySettings } from '@/components/settings/SecuritySettings';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata.pages');
    return { title: t('security') };
}

/** The rest of the page works without the list, so a failure only shows in its own card. */
async function readSessions(): Promise<AccountSessionList | null> {
    try {
        return await accountSessionsAPI.list();
    } catch (error) {
        console.error('The sessions of the account could not be read:', error);
        return null;
    }
}

export default async function SecuritySettingsPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    // Get fresh profile. A rejected session redirects to login instead of
    // 500ing the route; a real backend failure still reaches the error
    // boundary. See `requireFreshProfile`.
    const profile = await requireFreshProfile('settings/security');

    // APW-12 (Ever ID) — the Connected identities card, plus the notice a
    // connect attempt carried back in `?everId=`.
    const query = await searchParams;
    const [everId, sessions] = await Promise.all([
        getEverIdSecuritySettings(profile.id, query),
        readSessions(),
    ]);

    return (
        <SecuritySettings
            user={profile}
            everId={everId}
            sessions={sessions}
            passwordState={passwordStateOf(profile)}
        />
    );
}
