const NOTIFICATIONS_CHANGED = 'notifications:changed';

/** Tells the bell that a notification was read or dismissed somewhere else on the page. */
export function announceNotificationsChanged(): void {
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

export function onNotificationsChanged(listener: () => void): () => void {
    window.addEventListener(NOTIFICATIONS_CHANGED, listener);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, listener);
}
