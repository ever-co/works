import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { taskRefusalTextKey } from './task-refusal-text.shared';

// Vitest's root is `apps/web`, so the bundles resolve off the cwd.
const MESSAGES_DIR = resolve(process.cwd(), 'messages');
const NAMESPACE = 'dashboard.tasksPage.refusal';
const CODES_WITH_TEXT = [
    'TASK_BLOCKERS_OPEN',
    'TASK_MOVE_NOT_ALLOWED',
    'TASK_NOT_PERMITTED',
    'TASK_APPROVAL_NOT_ASKED',
    'TASK_NOT_IN_REVIEW',
];

const locales = readdirSync(MESSAGES_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.replace('.json', ''))
    .sort();

describe('Task refusal texts in every language', () => {
    it('covers every bundled language', () => {
        expect(locales.length).toBeGreaterThanOrEqual(21);
        expect(locales).toContain('en');
    });

    it.each(locales)('%s has a readable text for each code', (locale) => {
        const messages = JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8'));
        const faults: string[] = [];
        const translate = createTranslator({
            locale,
            messages,
            namespace: NAMESPACE,
            onError: (error) => faults.push(String(error.message)),
        }) as unknown as (key: string) => string;

        for (const code of CODES_WITH_TEXT) {
            const key = taskRefusalTextKey(code);
            if (!key) {
                faults.push(`${code} has no text`);
                continue;
            }
            const text = translate(key);
            expect(text, `${locale} ${code}`).not.toContain(NAMESPACE);
            expect(text.trim().length, `${locale} ${code}`).toBeGreaterThan(0);
        }
        expect(faults).toEqual([]);
    });
});
