import { useTranslations } from 'next-intl';
import { notificationChannelsAPI } from '@/lib/api/notification-channels';
import { PageListLoadFailed } from '@/components/common/ListLoadFailed';
import { NotificationChannelsSettings } from '@/components/settings/NotificationChannelsSettings';

function ChannelsCouldNotLoad() {
    const t = useTranslations('notifications-v2.channels');

    return (
        <div className="space-y-6">
            <header>
                <h1 className="hyphens-auto break-words text-2xl font-semibold">{t('title')}</h1>
                <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
            </header>
            <PageListLoadFailed list="channels" />
        </div>
    );
}

/**
 * EW-663 / EW-679 — Notification channels settings page.
 */
export default async function NotificationChannelsPage() {
    const initialChannels = await notificationChannelsAPI
        .list({ includeDisabled: true })
        .catch(() => null);
    if (!initialChannels) return <ChannelsCouldNotLoad />;

    return <NotificationChannelsSettings initialChannels={initialChannels} />;
}
