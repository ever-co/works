import type { NotificationChannelDelivery } from '@/lib/api/notification-channels';

/** Texts under `notifications-v2.channels.deliveries.status`. */
export type DeliveryStatusKey = 'delivered' | 'failed' | 'waiting';

export function statusKey(
    delivery: Pick<NotificationChannelDelivery, 'status'>,
): DeliveryStatusKey {
    if (delivery.status === 'delivered') return 'delivered';
    const hasEnded = delivery.status === 'failed' || delivery.status === 'dropped';
    if (hasEnded) return 'failed';
    return 'waiting';
}

export function isFailure(delivery: Pick<NotificationChannelDelivery, 'status'>): boolean {
    return statusKey(delivery) === 'failed';
}

/** Failures before the rest. The order inside each group stays: newest first, as the API sends it. */
export function failuresFirst(
    deliveries: readonly NotificationChannelDelivery[],
): NotificationChannelDelivery[] {
    const failed = deliveries.filter(isFailure);
    const others = deliveries.filter((delivery) => !isFailure(delivery));
    return [...failed, ...others];
}
