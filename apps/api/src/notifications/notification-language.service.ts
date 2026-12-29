import { Injectable, Logger } from '@nestjs/common';
import { UserRepository } from '@ever-works/agent/database';
import type { NotificationFanoutEvent } from '@ever-works/agent/notifications';
import type { NotificationTextValue } from '@ever-works/contracts';
import {
    DEFAULT_EMAIL_LOCALE,
    intlLocaleOf,
    pickEmailLocale,
    type EmailLocale,
} from '@src/mail/email-locale';
import {
    emailPhrase,
    formatPercent,
    hasEmailPhrase,
    type EmailPhraseSection,
} from '@src/mail/email-texts';

export type NotificationWords = Pick<NotificationFanoutEvent, 'title' | 'message' | 'actionLabel'>;

type ToldNotification = NotificationWords & Pick<NotificationFanoutEvent, 'text'>;

/**
 * Writes a notification in the language of the person's profile before it leaves the product, by
 * e-mail or to a chat channel. In the app the reader's own page does this.
 */
@Injectable()
export class NotificationLanguageService {
    private readonly logger = new Logger(NotificationLanguageService.name);

    constructor(private readonly users: UserRepository) {}

    /** The stored English when the notification names no sentences, or they cannot be written. */
    async wordsFor(notification: NotificationFanoutEvent): Promise<NotificationWords> {
        if (!notification.text) {
            return notification;
        }
        try {
            const user = await this.users.findById(notification.userId);
            return wordsIn(pickEmailLocale(user?.locale), notification);
        } catch (error) {
            this.logger.warn(
                `Notification event=${notification.eventKey} stays in English: ${String(error)}`,
            );
            return notification;
        }
    }
}

/** English keeps the stored words: some differ from the sentence in the app. */
export function wordsIn(locale: EmailLocale, notification: ToldNotification): NotificationWords {
    const { title, message, actionLabel, text } = notification;
    if (!text || locale === DEFAULT_EMAIL_LOCALE) {
        return { title, message, actionLabel };
    }
    const values: Record<string, string> = {};
    for (const [name, value] of Object.entries(text.values ?? {})) {
        values[name] = valueIn(locale, value);
    }
    const write = (section: EmailPhraseSection, key: string | undefined, stored: string) => {
        if (!key || !hasEmailPhrase(section, key)) {
            return stored;
        }
        return emailPhrase(section, key, locale, values);
    };
    return {
        title: write('notification-titles', text.title, title),
        message: write('notification-messages', text.message, message),
        actionLabel: write('notification-actions', text.action, actionLabel ?? '') || undefined,
    };
}

function valueIn(locale: EmailLocale, value: NotificationTextValue): string {
    if (typeof value === 'string') {
        return value;
    }
    if ('phrase' in value) {
        return emailPhrase('notification-phrases', value.phrase, locale);
    }
    if ('percent' in value) {
        return formatPercent(locale, value.percent);
    }
    if ('number' in value) {
        return new Intl.NumberFormat(intlLocaleOf(locale)).format(value.number);
    }
    if ('date' in value) {
        const day = new Intl.DateTimeFormat(intlLocaleOf(locale), {
            dateStyle: 'long',
            timeZone: 'UTC',
        });
        return day.format(new Date(value.date));
    }
    const amount = new Intl.NumberFormat(intlLocaleOf(locale), {
        style: 'currency',
        currency: value.currency.toUpperCase(),
    });
    return amount.format(value.cents / 100);
}
