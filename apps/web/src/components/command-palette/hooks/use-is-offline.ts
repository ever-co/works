'use client';

import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
    window.addEventListener('online', onChange);
    window.addEventListener('offline', onChange);
    return () => {
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
    };
}

const readInBrowser = (): boolean => navigator.onLine === false;
const readOnServer = (): boolean => false;

/** Whether the browser says it has no connection. */
export function useIsOffline(): boolean {
    return useSyncExternalStore(subscribe, readInBrowser, readOnServer);
}
