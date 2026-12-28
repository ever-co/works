import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeMessages, localeNames } from './locale-messages';

describeAreaStrings({
    name: 'Task board',
    root: 'dashboard.tasksPage.board',
    sameAsEnglishIn: {
        diffUnknown: ['es', 'fr', 'it', 'nl'],
    },
    leafCount: 40,
    numericValues: { count: 3, days: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'Task run menu',
    root: 'dashboard.tasksPage.runMenu',
    leafCount: 27,
});

describeAreaStrings({
    name: 'Reason of a waiting run',
    root: 'dashboard.queuedReason',
    leafCount: 12,
});

describeAreaStrings({
    name: 'Task planning',
    root: 'dashboard.tasksPage.planning',
    sameAsEnglishIn: {
        section: ['nl'],
    },
    leafCount: 12,
});

describeAreaStrings({
    name: 'Task board columns',
    root: 'dashboard.tasksPage.status',
    sameAsEnglishIn: {
        backlog: ['de', 'it', 'nl', 'pl', 'pt'],
        in_review: ['nl'],
    },
    leafCount: 7,
});

const COLUMNS = [
    'backlog',
    'todo',
    'in_progress',
    'in_review',
    'blocked',
    'done',
    'cancelled',
] as const;

describe('Task board columns', () => {
    it.each(localeNames())('have a name of their own in %s', (locale) => {
        const t = createTranslator({
            locale,
            messages: localeMessages(locale),
            namespace: 'dashboard.tasksPage.status',
        });
        const names = COLUMNS.map((column) => t(column));

        expect(new Set(names).size, names.join(', ')).toBe(names.length);
    });

    it.each(localeNames())('are the same on the page of an App Work in %s', (locale) => {
        const { tasksPage, workDetail } = localeMessages(locale).dashboard;
        const { in_progress: inProgress, in_review: inReview, ...others } = tasksPage.status;

        expect(workDetail.appProvisioning.status).toMatchObject({
            ...others,
            inProgress,
            inReview,
        });
    });
});
