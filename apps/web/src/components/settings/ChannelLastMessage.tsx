'use client';

import { useTranslations } from 'next-intl';
import { useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import type { NotificationChannelDelivery } from '@/lib/api/notification-channels';

/** When the last message went to a channel. That one failed is said under the name of the channel. */
export function ChannelLastMessage({
    delivery,
}: {
    delivery?: NotificationChannelDelivery | null;
}) {
    const t = useTranslations('notifications-v2.channels');
    const dateTimeText = useDateTimeText();
    const relativeTimeText = useRelativeTimeText();

    if (!delivery) {
        return <span className="text-muted-foreground">{t('noMessageYet')}</span>;
    }
    return (
        <time dateTime={delivery.createdAt} title={dateTimeText(delivery.createdAt)}>
            {relativeTimeText(delivery.createdAt)}
        </time>
    );
}
