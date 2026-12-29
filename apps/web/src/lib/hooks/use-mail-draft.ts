'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { MailFields } from '@/lib/agent-mail-reply';

const KEY_PREFIX = 'agent-mail-draft:';
const KEPT_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const FIELD_NAMES = ['to', 'cc', 'subject', 'bodyText'] as const;

interface StoredMail extends MailFields {
    savedAt: number;
}

/** One draft per Agent and per email that is answered, and one for a new email. */
export function mailDraftKey(agentId: string, answeredId?: string): string {
    return `${KEY_PREFIX}${agentId}:${answeredId ?? 'new'}`;
}

function readStored(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function parseStored(raw: string | null): StoredMail | null {
    if (raw === null) return null;
    try {
        const stored = JSON.parse(raw) as Partial<StoredMail> | null;
        const hasAllFields = FIELD_NAMES.every((name) => typeof stored?.[name] === 'string');
        if (!hasAllFields) return null;
        return stored as StoredMail;
    } catch {
        return null;
    }
}

/** False when the browser keeps nothing: private mode, or its storage is full. */
function store(key: string, fields: MailFields): boolean {
    try {
        const stored: StoredMail = { ...fields, savedAt: Date.now() };
        window.localStorage.setItem(key, JSON.stringify(stored));
        return true;
    } catch {
        return false;
    }
}

function forget(key: string): void {
    try {
        window.localStorage.removeItem(key);
    } catch {
        // Nothing was stored either.
    }
}

/** `shownKey` stays, whatever its age: the person has its text on the screen. */
function forgetOldDrafts(shownKey: string): void {
    try {
        const keys = Object.keys(window.localStorage).filter((key) => key.startsWith(KEY_PREFIX));
        for (const key of keys) {
            if (key === shownKey) continue;
            const savedAt = parseStored(readStored(key))?.savedAt ?? 0;
            const isOld = Date.now() - savedAt > KEPT_FOR_MS;
            if (isOld) forget(key);
        }
    } catch {
        // The browser gives no access to its storage.
    }
}

function isSameMail(one: MailFields, other: MailFields): boolean {
    return FIELD_NAMES.every((name) => one[name] === other[name]);
}

const subscribeToNothing = () => () => undefined;
const nothingStored = () => null;

/**
 * The fields of an email that is being written, kept in this browser until it is sent, so leaving
 * the page loses nothing. `start` is what the form holds before anything is typed.
 */
export function useMailDraft(key: string, start: MailFields) {
    const raw = useSyncExternalStore(subscribeToNothing, () => readStored(key), nothingStored);
    const kept = useMemo(() => parseStored(raw), [raw]);
    const [typed, setTyped] = useState<MailFields | null>(null);
    const [isKept, setIsKept] = useState(true);
    const fields: MailFields = typed ?? kept ?? start;

    useEffect(() => forgetOldDrafts(key), [key]);

    const change = (part: Partial<MailFields>) => {
        const next: MailFields = { ...fields, ...part };
        setTyped(next);
        if (isSameMail(next, start)) {
            forget(key);
            return;
        }
        setIsKept(store(key, next));
    };

    const startOver = () => {
        forget(key);
        setTyped(start);
    };

    const hasOwnText = !isSameMail(fields, start);

    return { fields, change, startOver, hasOwnText, isKept: hasOwnText && isKept };
}
