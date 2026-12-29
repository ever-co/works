'use client';

import { createContext, useContext } from 'react';

export interface WhatsNewUnread {
    /** The number on the top-bar button; `null` when unknown. */
    unreadCount: number | null;
    setUnreadCount: (count: number | null) => void;
}

const NO_SHELL: WhatsNewUnread = { unreadCount: null, setUnreadCount: () => undefined };

/**
 * What's new (AW-14) — the unread count the dashboard shell keeps for its
 * top-bar button, so a page that marks entries read lowers the same number.
 */
export const WhatsNewUnreadContext = createContext<WhatsNewUnread>(NO_SHELL);

export function useWhatsNewUnread(): WhatsNewUnread {
    return useContext(WhatsNewUnreadContext);
}
