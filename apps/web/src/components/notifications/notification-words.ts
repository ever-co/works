'use client';

import { useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { readNotificationText, type NotificationTextValue } from '@ever-works/contracts';
import type { Notification } from '@/lib/api/notifications';
import { formatMoneyCents } from '@/lib/utils/money';

type Translate = ReturnType<typeof useTranslations<'dashboard.notificationTexts'>>;
type Values = Readonly<Record<string, NotificationTextValue>>;
type Sentence = { group: 'titles' | 'messages' | 'actions'; key: string | undefined };

export type NotificationWords = Pick<Notification, 'title' | 'message' | 'actionLabel'>;

/** A key names one of our own sentences, never a path to other texts. */
const KEY = /^[a-z][A-Za-z0-9]*$/;
const PLACEHOLDER = /\{(\w+)\}/g;

function ownText(t: Translate, group: string, key: string | undefined): string | null {
    if (!key || !KEY.test(key)) return null;
    const path = `${group}.${key}` as never;
    if (!t.has(path)) return null;
    return String(t.raw(path));
}

function dayText(locale: string, day: string): string {
    const format = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
    return format.format(new Date(day));
}

function valueText(
    t: Translate,
    locale: string,
    value: NotificationTextValue | undefined,
): string | null {
    if (value === undefined) return null;
    if (typeof value === 'string') return value;
    if ('phrase' in value) return ownText(t, 'phrases', value.phrase);
    if ('percent' in value) {
        const share = new Intl.NumberFormat(locale, { style: 'percent' });
        return share.format(value.percent / 100);
    }
    if ('number' in value) return new Intl.NumberFormat(locale).format(value.number);
    if ('date' in value) return dayText(locale, value.date);
    return formatMoneyCents(value.cents, value.currency, locale);
}

/** Null when the sentence is not one this build has, or one of its values is missing. */
function sentenceText(
    t: Translate,
    locale: string,
    { group, key }: Sentence,
    values: Values,
): string | null {
    const raw = ownText(t, group, key);
    if (raw === null) return null;
    const written: Record<string, string> = {};
    for (const [, name] of raw.matchAll(PLACEHOLDER)) {
        const text = valueText(t, locale, values[name]);
        if (text === null) return null;
        written[name] = text;
    }
    return t(`${group}.${key}` as never, written as never);
}

/**
 * The words of a notification in the reader's language. What cannot be written faithfully stays
 * the way it is stored, in English: a notification from before the keys, a sentence this build
 * does not have, a value that is missing.
 */
export function notificationWords(
    t: Translate,
    locale: string,
    notification: NotificationWords & Pick<Notification, 'metadata'>,
): NotificationWords {
    const { title, message, actionLabel, metadata } = notification;
    const stored = { title, message, actionLabel };
    const text = readNotificationText(metadata);
    if (!text) return stored;
    const values = text.values ?? {};
    const write = (sentence: Sentence) => sentenceText(t, locale, sentence, values);
    try {
        return {
            title: write({ group: 'titles', key: text.title }) ?? title,
            message: write({ group: 'messages', key: text.message }) ?? message,
            actionLabel: write({ group: 'actions', key: text.action }) ?? actionLabel,
        };
    } catch {
        return stored;
    }
}

/** {@link notificationWords} for the language of the page. */
export function useNotificationWords(): (notification: Notification) => NotificationWords {
    const t = useTranslations('dashboard.notificationTexts');
    const locale = useLocale();
    return useCallback((notification) => notificationWords(t, locale, notification), [t, locale]);
}
