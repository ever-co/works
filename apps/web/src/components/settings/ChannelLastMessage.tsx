'use client';

import { useTranslations } from 'next-intl';
import { useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import type { NotificationChannelDelivery } from '@/lib/api/notification-channels';

/** When the last message went to a channel, for the line below its name. */
export function ChannelLastMessage({ delivery }: { delivery: NotificationChannelDelivery }) {
    const t = useTranslations('notifications-v2.channels');
    const dateTimeText = useDateTimeText();
    const relativeTimeText = useRelativeTimeText();

    return (
        <time
            dateTime={delivery.createdAt}
            title={dateTimeText(delivery.createdAt)}
            className="block text-xs font-normal text-muted-foreground"
        >
            {t('lastMessage', { when: relativeTimeText(delivery.createdAt) })}
        </time>
    );
}
