'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useDateTimeText } from '@/components/ui/show-datetime';
import {
    taskActivityPhrase,
    type TaskActivityPhrase,
    type TaskActivityRowInput,
} from './task-activity-text';

/**
 * What a Task's activity row says, in the page's language: "Moved from To do to In progress".
 * `null` for a row whose kind has no sentence, which keeps the summary the API stored.
 */
export function useTaskActivityText(): (row: TaskActivityRowInput) => string | null {
    const t = useTranslations('dashboard.tasksPage.activity.rows');
    const tStatus = useTranslations('dashboard.tasksPage.status');
    const locale = useLocale();
    const dateTimeText = useDateTimeText();

    const statusLabel = (status: string): string => {
        if (!tStatus.has(status as never)) {
            return status;
        }
        return tStatus(status as never);
    };

    const phraseText = (phrase: TaskActivityPhrase): string => {
        if (phrase.key === 'changed') {
            const names = phrase.fields.map((field) => t(`fields.${field}`));
            const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
            return t('changed', { fields: list.format(names) });
        }
        if (phrase.key === 'scheduled') {
            return t('scheduled', { time: dateTimeText(phrase.time) });
        }
        if (phrase.key === 'moved') {
            return t('moved', { from: statusLabel(phrase.from), to: statusLabel(phrase.to) });
        }
        if (phrase.key === 'askedToReview' || phrase.key === 'askedToApprove') {
            return t(phrase.key, { name: phrase.name });
        }
        return t(phrase.key);
    };

    return (row) => {
        const phrase = taskActivityPhrase(row);
        if (!phrase) {
            return null;
        }
        return phraseText(phrase);
    };
}
