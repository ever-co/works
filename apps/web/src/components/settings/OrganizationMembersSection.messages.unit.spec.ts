import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/app/actions/dashboard/org-members', () => ({}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { INVITE_ERROR_CODES } from './OrganizationMembersSection';

// Vitest's root is `apps/web`, so the bundles resolve off the cwd.
const MESSAGES_DIR = resolve(process.cwd(), 'messages');
const NAMESPACE = 'organizations.settings.members.errors';

const locales = readdirSync(MESSAGES_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.replace('.json', ''))
    .sort();

describe('organization invite refusals in every language', () => {
    it('covers every bundled language', () => {
        expect(locales.length).toBeGreaterThanOrEqual(21);
    });

    it.each(locales)('%s has a text for each refusal', (locale) => {
        const messages = JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8'));
        const faults: string[] = [];
        const translate = createTranslator({
            locale,
            messages,
            namespace: NAMESPACE,
            onError: (error) => faults.push(String(error.message)),
        }) as unknown as (key: string) => string;

        for (const code of INVITE_ERROR_CODES) {
            const text = translate(code);
            expect(text, `${locale} ${code}`).not.toContain(NAMESPACE);
            expect(text.trim().length, `${locale} ${code}`).toBeGreaterThan(0);
        }
        expect(faults).toEqual([]);
    });
});
