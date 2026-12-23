import { describe, expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { LOCALES } from '@/lib/constants';
import { createReportTexts, type ReportSubject } from './report-texts';

const german = createReportTexts('de', localeMessages('de'));
const english = createReportTexts('en', localeMessages('en'));

describe('createReportTexts', () => {
    it.each<[ReportSubject, string, unknown, string]>([
        ['tasks', 'status', 'in_review', 'In Prüfung'],
        ['members', 'role', 'viewer', 'Betrachter'],
        ['agents', 'status', 'paused', 'Pausiert'],
        ['tasks', 'status', 'canceled', 'Abgebrochen'],
        ['notifications', 'read', false, 'Nein'],
        ['works', 'domainType', 'services', 'Dienstleistungen'],
        ['works', 'domainType', undefined, 'Unbekannt'],
    ])('names %s.%s = %s the way the page does', (subject, field, raw, word) => {
        expect(german.value(subject, field, raw)).toBe(word);
    });

    it('leaves a value without a word readable', () => {
        expect(german.value('agents', 'model', 'gpt-5_mini')).toBe('Gpt 5 Mini');
        expect(german.value('agents', 'status', 'constructor')).toBe('Constructor');
    });

    it('never translates a name somebody typed', () => {
        expect(german.value('items', 'category', 'draft')).toBe('Draft');
        expect(german.value('works', 'slug', 'Balkon Garten')).toBe('Balkon Garten');
    });

    it('builds the title from what is counted and how', () => {
        expect(german.title('tasks', 'createdPerDay')).toBe('Aufgaben nach Erstellungstag');
        expect(german.titleBy('tasks', 'priority')).toBe('Aufgaben nach Priorität');
        expect(german.titleBy('tasks', 'assignee_id')).toBe('Aufgaben nach Assignee Id');
        expect(german.titleBy('tasks', 'toString')).toBe('Aufgaben nach ToString');
    });

    it('keeps the English cards as they were', () => {
        expect(english.titleBy('tasks', 'status')).toBe('Tasks by status');
        expect(english.title('missions', 'board')).toBe('Missions board');
        expect(english.title('tasks', 'createdPerDay')).toBe('Tasks created per day');
        expect(english.value('tasks', 'status', 'done')).toBe('Done');
        expect(english.month('2026-12-01T00:00:00.000Z')).toBe('December 2026');
    });

    it('writes the month of a budget in the language of the page', () => {
        expect(german.month('2026-12-01T00:00:00.000Z')).toBe('Dezember 2026');
        expect(german.month(undefined)).toBe('—');
    });

    it.each(LOCALES)('has every plural form in %s', (locale) => {
        const texts = createReportTexts(locale, localeMessages(locale));
        // Arabic and Hebrew write none, one and two as words.
        for (const count of [3, 5, 11, 21, 100]) {
            const number = String(count);
            expect(texts.items(count)).toContain(number);
            expect(texts.runs(count)).toContain(number);
            expect(texts.itemsBy(count, 'status')).toContain(number);
        }
    });
});
