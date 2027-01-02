import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { ROUTES } from '@/lib/constants';
import { inCurrentWorkspace } from '@/lib/current-workspace';

export default async function ProfileRedirect() {
    redirect({
        locale: await getLocale(),
        href: await inCurrentWorkspace(ROUTES.DASHBOARD_SETTINGS),
    });
}
