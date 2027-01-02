import { APP_DEPLOYMENT_STATES, EMAIL_MESSAGE_STATUSES } from '@ever-works/contracts';
import { describe, expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { AgentStatus } from '@/lib/api/agents.shared';
import type { WorkProposalStatus } from '@/lib/api/work-proposals';
import { LOCALES } from '@/lib/constants';
import { createReportTexts, type ReportSubject } from './report-texts';

const german = createReportTexts('de', localeMessages('de'));
const english = createReportTexts('en', localeMessages('en'));

const AGENT_STATUSES: AgentStatus[] = ['draft', 'active', 'paused', 'running', 'error', 'archived'];
const IDEA_STATUSES: WorkProposalStatus[] = [
    'pending',
    'queued',
    'building',
    'failed',
    'accepted',
    'dismissed',
];

/** Lists of a report with every state the API stores for them. */
const STATES: [ReportSubject, string, readonly string[]][] = [
    ['deployments', 'state', APP_DEPLOYMENT_STATES],
    ['emailMessages', 'status', EMAIL_MESSAGE_STATUSES],
    ['agents', 'status', AGENT_STATUSES],
    ['ideas', 'status', IDEA_STATUSES],
];

describe('createReportTexts', () => {
    it.each<[ReportSubject, string, unknown, string]>([
        ['tasks', 'status', 'in_review', 'In Prüfung'],
        ['members', 'role', 'viewer', 'Betrachter'],
        ['agents', 'status', 'paused', 'Pausiert'],
        ['agents', 'status', 'draft', 'Entwurf'],
        ['tasks', 'status', 'canceled', 'Abgebrochen'],
        ['deployments', 'state', 'READY', 'Bereit'],
        ['deployments', 'state', 'ROLLED_BACK', 'Zurückgesetzt'],
        ['emailMessages', 'status', 'escalated', 'An eine Person übergeben'],
        ['notifications', 'isRead', false, 'Nein'],
        ['works', 'domainType', 'services', 'Dienstleistungen'],
        ['works', 'domainType', undefined, 'Unbekannt'],
    ])('names %s.%s = %s the way the page does', (subject, field, raw, word) => {
        expect(german.value(subject, field, raw)).toBe(word);
    });

    it.each(STATES)('has a German word for every state of %s.%s', (subject, field, states) => {
        const withoutWord = states.filter((state) => {
            const code = state.toLowerCase().replaceAll('_', ' ');
            return german.value(subject, field, state).toLowerCase() === code;
        });

        expect(withoutWord).toEqual([]);
    });

    it.each(LOCALES)('gives two states of one list two words in %s', (locale) => {
        const texts = createReportTexts(locale, localeMessages(locale));
        for (const [subject, field, states] of STATES) {
            const words = states.map((state) => texts.value(subject, field, state));
            expect(new Set(words).size, words.join(', ')).toBe(states.length);
        }
    });

    it.each(LOCALES)('has a word for every value and every way of grouping in %s', (locale) => {
        const wordsOf = (language: string) => {
            const { values, how } = localeMessages(language).dashboard.aiChat.reports;
            return { ...values, ...how };
        };
        const words = wordsOf(locale);
        expect(Object.keys(words)).toEqual(Object.keys(wordsOf('en')));
        expect(Object.values(words)).not.toContain('');
    });

    it('leaves a value without a word readable', () => {
        expect(german.value('agents', 'modelId', 'gpt-5_mini')).toBe('Gpt 5 Mini');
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
