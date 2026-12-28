const NOTIFICATIONS_CHANGED = 'notifications:changed';

/** The bell and the page of all notifications read and dismiss the same rows. */
type Place = 'bell' | 'page';

export type NotificationsChange = { kind: 'read' | 'dismissed'; id: string } | { kind: 'allRead' };

interface AnnouncedChange {
    from: Place;
    change: NotificationsChange;
}

/** Tells the other place what was just done here, once the server has accepted it. */
export function announceNotificationsChange(from: Place, change: NotificationsChange): void {
    const detail: AnnouncedChange = { from, change };
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED, { detail }));
}

export function onNotificationsChange(
    from: Place,
    listener: (change: NotificationsChange) => void,
): () => void {
    const hear = (event: Event) => {
        const { detail } = event as CustomEvent<AnnouncedChange>;
        if (detail.from === from) listener(detail.change);
    };
    window.addEventListener(NOTIFICATIONS_CHANGED, hear);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, hear);
}
