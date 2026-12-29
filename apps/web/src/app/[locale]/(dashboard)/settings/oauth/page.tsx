import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { ROUTES } from '@/lib/constants';

/** The first notifications and mails about an expired Git sign-in lead here. */
export default async function OAuthSettingsRedirect() {
    redirect({
        locale: await getLocale(),
        href: ROUTES.DASHBOARD_SETTINGS_PLUGIN_CATEGORY('git-provider'),
    });
}
