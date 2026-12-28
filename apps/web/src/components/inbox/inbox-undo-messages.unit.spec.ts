import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

/** Taking back an answer, in every language the app ships. */

const MESSAGES_DIR = resolve(process.cwd(), 'messages');
const LOCALES = readdirSync(MESSAGES_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.replace('.json', ''));

interface Messages {
    dashboard: {
        inbox: { decisions: { undo: Record<string, string> } };
        tasksPage: { deliveryPosts: Record<string, string> };
    };
}

function readMessages(locale: string): Messages {
    return JSON.parse(readFileSync(resolve(MESSAGES_DIR, `${locale}.json`), 'utf8')) as Messages;
}

function undoTexts(messages: Messages): Record<string, string> {
    return {
        ...messages.dashboard.inbox.decisions.undo,
        answerWithdrawn: messages.dashboard.tasksPage.deliveryPosts.answerWithdrawn,
    };
}

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

const ENGLISH = undoTexts(readMessages('en'));

describe('the undo texts', () => {
    it('cover all 21 languages', () => {
        expect(LOCALES).toHaveLength(21);
    });

    it.each(LOCALES)('%s has every text with the same placeholders', (locale) => {
        const texts = undoTexts(readMessages(locale));
        expect(Object.keys(texts).sort()).toEqual(Object.keys(ENGLISH).sort());
        for (const [key, english] of Object.entries(ENGLISH)) {
            expect(placeholders(texts[key]), key).toEqual(placeholders(english));
        }
    });

    it.each(LOCALES.filter((locale) => locale !== 'en'))('%s is translated', (locale) => {
        const texts = undoTexts(readMessages(locale));
        for (const [key, english] of Object.entries(ENGLISH)) {
            expect(texts[key], key).not.toBe(english);
        }
    });

    it.each(LOCALES)('%s names the Agent and the question when it is shown', (locale) => {
        const t = createTranslator({
            locale,
            messages: readMessages(locale) as never,
            onError: (error) => {
                throw error;
            },
        }) as unknown as (key: string, values: Record<string, string>) => string;

        expect(t('dashboard.inbox.decisions.undo.acted', { agent: 'Nova' })).toContain('Nova');
        expect(
            t('dashboard.tasksPage.deliveryPosts.answerWithdrawn', { question: 'Which plan?' }),
        ).toContain('Which plan?');
    });
});
