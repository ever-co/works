import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RTL_LOCALES } from '@/lib/constants';
import { readLocaleBundle } from './locale-messages';
import { movingSigns, sentences, unmarkedValues } from './moving-signs';

/** Whole values, shown in a place that says its own direction: a mark could be copied with them. */
const IN_THEIR_OWN_PLACE = [
    {
        key: 'dashboard.workDetail.deploy.subdomain.helperSuffix',
        file: 'works/detail/deploy/SubdomainManagement.tsx',
        place: /<div dir="ltr"[^>]*>\s*<Input\s[\s\S]*?\{hostSuffix\}/,
    },
    {
        key: 'dashboard.workDetail.settings.websiteConfig.sections.customMenu.pathPlaceholder',
        file: 'works/detail/shared/WebsiteSettingsForm.tsx',
        place: /dir="ltr"\s+placeholder=\{tSettings\('sections\.customMenu\.pathPlaceholder'\)\}/,
    },
];

/** The names under which a text receives a path, a command or a flag. */
const INSERTED_VALUES = ['path', 'root', 'command', 'flags?'];

/** Texts whose marks are still missing. The list only gets shorter. */
const KNOWN_WITHOUT_MARKS = ['dashboard.workDetail.appDeploy.preconditions.specInvalid'];

describe('Signs that move in right-to-left text', () => {
    it('finds a flag, a path and a file name behind right-to-left text', () => {
        expect(movingSigns('הפעילו עם --manage תחילה')).toEqual(['--manage']);
        expect(movingSigns('ממופה ל-/workspace')).toEqual(['/workspace']);
        expect(movingSigns('~/code/app')).toEqual(['~/code/app']);
        expect(movingSigns('افتح .env أولاً')).toEqual(['.env']);
    });

    it('finds the sign of a number', () => {
        expect(movingSigns('+{count} נוספים')).toEqual(['+']);
        expect(movingSigns('{count, plural, one {+# نتيجة} other {+# نتائج}}')).toEqual(['+', '+']);
        expect(movingSigns('\u200e+{added} −{removed} · {files} קבצים')).toEqual([]);
    });

    it('leaves a command, a marked word and a plain slash alone', () => {
        expect(movingSigns('git -C ~/code/api status --short')).toEqual([]);
        expect(movingSigns('הפעילו עם \u200e--manage\u200e תחילה')).toEqual([]);
        expect(movingSigns('Linux/macOS')).toEqual([]);
        expect(movingSigns('מתחיל ב-/ או באות')).toEqual([]);
        expect(movingSigns('עד $100 בחודש')).toEqual([]);
        expect(movingSigns('+ הוספה')).toEqual([]);
    });

    it('finds an inserted path without its marks', () => {
        expect(unmarkedValues('נתיב {path}.', ['path'])).toEqual(['{path}.']);
        expect(unmarkedValues('ב-\u200e/workspace/{path}\u200e', ['path'])).toEqual([]);
        expect(unmarkedValues('פתיחת {url}', ['path'])).toEqual([]);
    });
});

describe('A value that is shown alone', () => {
    it.each(IN_THEIR_OWN_PLACE)('is read from left to right: $key', ({ file, place }) => {
        const source = readFileSync(join(process.cwd(), 'src/components', file), 'utf8');

        expect(source).toMatch(place);
    });
});

describe.each([...RTL_LOCALES])('The texts of every page in %s', (locale) => {
    const leftOut = [...KNOWN_WITHOUT_MARKS, ...IN_THEIR_OWN_PLACE.map(({ key }) => key)];
    const texts = sentences(readLocaleBundle(locale)).filter(({ key }) => !leftOut.includes(key));

    it('keep the sign of a path, a flag and a number in front', () => {
        const moving = texts
            .map(({ key, text }) => ({ key, signs: movingSigns(text) }))
            .filter(({ signs }) => signs.length > 0);

        expect(texts.length).toBeGreaterThan(10_000);
        expect(moving).toEqual([]);
    });

    it('put an inserted path, command or flag between two marks', () => {
        const unmarked = texts
            .map(({ key, text }) => ({
                key,
                values: unmarkedValues(text, INSERTED_VALUES),
            }))
            .filter(({ values }) => values.length > 0);

        expect(unmarked).toEqual([]);
    });
});
