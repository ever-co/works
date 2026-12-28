'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { listNotificationChannelDeliveries } from '@/app/actions/notification-channels';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useDateTimeText } from '@/components/ui/show-datetime';
import type {
    NotificationChannel,
    NotificationChannelDelivery,
} from '@/lib/api/notification-channels';
import { failuresFirst, isFailure, statusKey } from './notification-channel-deliveries';

interface Props {
    channel: NotificationChannel;
    onClose: () => void;
}

type Loaded =
    | { state: 'loading' }
    | { state: 'failed'; reason: string | undefined }
    | { state: 'ready'; deliveries: NotificationChannelDelivery[] };

const STATUS_STYLE = {
    delivered: 'text-green-600 dark:text-green-400',
    failed: 'text-red-600 dark:text-red-400',
    waiting: 'text-muted-foreground',
} as const;

/** The last attempts to deliver through one channel: what failed comes first, with its reason. */
export function NotificationChannelDeliveriesDialog({ channel, onClose }: Props) {
    const t = useTranslations('notifications-v2.channels');
    const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const channelId = channel.id;

    const load = useCallback(async (): Promise<Loaded> => {
        try {
            const result = await listNotificationChannelDeliveries(channelId);
            if (!result.success) return { state: 'failed', reason: result.error };
            return { state: 'ready', deliveries: failuresFirst(result.deliveries ?? []) };
        } catch {
            return { state: 'failed', reason: undefined };
        }
    }, [channelId]);

    useEffect(() => {
        let isCurrent = true;
        void load().then((next) => {
            if (isCurrent) setLoaded(next);
        });
        return () => {
            isCurrent = false;
        };
    }, [load, attempt]);

    function tryAgain() {
        setLoaded({ state: 'loading' });
        setAttempt((count) => count + 1);
    }

    return (
        <Dialog open onOpenChange={onClose}>
            <DialogContent>
                <DialogClose onClose={onClose} />
                <DialogHeader>
                    <DialogTitle className="pe-8 text-lg font-semibold break-words">
                        {t('deliveries.title', { channel: channel.name })}
                    </DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                    {channel.disabledAt && (
                        <p className="text-sm text-amber-700 dark:text-amber-400">
                            {t('deliveries.pausedNote')}
                        </p>
                    )}
                    {loaded.state === 'loading' && (
                        <p role="status" className="text-sm text-muted-foreground">
                            {t('deliveries.loading')}
                        </p>
                    )}
                    {loaded.state === 'failed' && (
                        <div className="space-y-3">
                            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                                {loaded.reason || t('deliveries.loadFailed')}
                            </p>
                            <Button type="button" size="sm" variant="secondary" onClick={tryAgain}>
                                {t('deliveries.tryAgain')}
                            </Button>
                        </div>
                    )}
                    {loaded.state === 'ready' && (
                        <DeliveryList
                            deliveries={loaded.deliveries}
                            isPaused={Boolean(channel.disabledAt)}
                        />
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}

function DeliveryList({
    deliveries,
    isPaused,
}: {
    deliveries: readonly NotificationChannelDelivery[];
    isPaused: boolean;
}) {
    const t = useTranslations('notifications-v2.channels');
    const dateTimeText = useDateTimeText();
    const failedCount = deliveries.filter(isFailure).length;

    if (deliveries.length === 0) {
        return <p className="text-sm text-muted-foreground">{t('deliveries.empty')}</p>;
    }
    return (
        <>
            <div className="space-y-1 text-sm">
                <p className="font-medium">
                    {t('deliveries.failedCount', { failed: failedCount, total: deliveries.length })}
                </p>
                {failedCount > 0 && !isPaused && (
                    <p className="text-muted-foreground">
                        {t('deliveries.advice', {
                            edit: t('actions.edit'),
                            test: t('actions.test'),
                        })}
                    </p>
                )}
            </div>
            <ul className="max-h-[50vh] divide-y overflow-y-auto text-sm">
                {deliveries.map((delivery) => {
                    const status = statusKey(delivery);
                    return (
                        <li key={delivery.id} className="space-y-1 py-2">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                                <span className={`font-medium ${STATUS_STYLE[status]}`}>
                                    {t(`deliveries.status.${status}`)}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                    {dateTimeText(delivery.createdAt)}
                                </span>
                            </div>
                            {isFailure(delivery) && (
                                <p dir="auto" className="break-words text-muted-foreground">
                                    {delivery.error || t('deliveries.noReason')}
                                </p>
                            )}
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
