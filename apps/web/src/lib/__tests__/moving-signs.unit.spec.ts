import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RTL_LOCALES } from '@/lib/constants';
import { readLocaleBundle } from './locale-messages';
import { joinedWords, movingSigns, sentences, unmarkedValues } from './moving-signs';

/** Whole values, shown in a place that says its own direction: a mark could be copied with them. */
const IN_THEIR_OWN_PLACE = [
    {
        key: 'dashboard.workDetail.deploy.subdomain.helperSuffix',
        file: 'works/detail/deploy/SubdomainManagement.tsx',
        place: /<div\s+dir="ltr"[^>]*>\s*<Input\s[\s\S]*?\{hostSuffix\}/,
    },
    {
        key: 'dashboard.workDetail.settings.websiteConfig.sections.customMenu.pathPlaceholder',
        file: 'works/detail/shared/WebsiteSettingsForm.tsx',
        place: /dir="ltr"\s+placeholder=\{tSettings\('sections\.customMenu\.pathPlaceholder'\)\}/,
    },
    {
        key: 'dashboard.missionsPage.newPage.schedulePlaceholder',
        file: 'missions/NewMissionForm.tsx',
        place: /id="new-mission-schedule"\s+type="text"\s+dir="ltr"/,
    },
    {
        key: 'dashboard.taskTriggers.form.variablesPlaceholder',
        file: 'tasks/TaskTriggersClient.tsx',
        place: /dir="ltr"\s+value=\{form\.variables\}/,
    },
    {
        key: 'dashboard.agentsPage.capabilities.initScript.placeholder',
        file: 'agents/AgentCapabilitiesClient.tsx',
        place: /dir="ltr"\s+value=\{script\}/,
    },
];

/** Schedules such as `0 9 * * *`: from right to left their five fields change their order. */
const SCHEDULES = [
    { file: 'missions/MissionCard.tsx', place: /<code dir="ltr"[^>]*>\s*\{mission\.schedule\}/ },
    { file: 'missions/MissionDetailClient.tsx', place: /dir="ltr"\s+value=\{scheduleDraft\}/ },
    {
        file: 'tasks/TaskRecurringSection.tsx',
        place: /id="task-recurring-cron"\s+type="text"\s+dir="ltr"/,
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

    it('finds a number with a hyphen or a tilde and a flag of one letter', () => {
        expect(movingSigns('מכסה (-1 = ללא הגבלה)')).toEqual(['-1']);
        expect(movingSigns('הוסיפו -y)')).toEqual(['-y']);
        expect(movingSigns('توليد (~10 عناصر)')).toEqual(['~']);
        expect(movingSigns('ב-Work, ב-24 שעות')).toEqual([]);
    });

    it('finds a number sign and a currency sign only behind Arabic text', () => {
        expect(movingSigns('طلب السحب #{number}')).toEqual(['#']);
        expect(movingSigns('{gap, plural, other {# عضو}}: ${price, number}')).toEqual(['$']);
        expect(movingSigns('طلب السحب \u200e#{number}')).toEqual([]);
        expect(movingSigns('طلب PR #{number}')).toEqual([]);
        expect(movingSigns('خطة Pro، $20')).toEqual([]);
        expect(movingSigns('בקשת משיכה #{number}')).toEqual([]);
    });

    it('finds a name behind its tag, a sign at the end of a word and a schedule', () => {
        expect(movingSigns('אל <account>@{username}</account> כדי')).toEqual(['@{username}']);
        expect(movingSigns('ומבנה תיקיית data/')).toEqual(['data/']);
        expect(movingSigns('\u200edata/ כאן')).toEqual(['data/']);
        expect(movingSigns('מזהה \u200e(ac_*) של')).toEqual(['ac_*']);
        expect(movingSigns('לדוגמה: 0 9 * * * רץ')).toEqual(['0 9 * * *']);
        expect(movingSigns('לדוגמה: \u200e0 9 * * *\u200e רץ')).toEqual([]);
    });

    it('leaves a slash between two words, a footnote and plain numbers alone', () => {
        expect(movingSigns('API/ממשק')).toEqual([]);
        expect(movingSigns('ראו 10* למטה')).toEqual([]);
        expect(movingSigns('שלבים 1 2 3 4 5 לפי הסדר')).toEqual([]);
    });

    it('leaves a command, a marked word and a plain slash alone', () => {
        expect(movingSigns('git -C ~/code/api status --short')).toEqual([]);
        expect(movingSigns('הפעילו עם \u200e--manage\u200e תחילה')).toEqual([]);
        expect(movingSigns('Linux/macOS')).toEqual([]);
        expect(movingSigns('מתחיל ב-/ או באות')).toEqual([]);
        expect(movingSigns('עד $100 בחודש')).toEqual([]);
        expect(movingSigns('+ הוספה')).toEqual([]);
    });

    it('finds a number that joins the left-to-right word in front of it', () => {
        const files = '{files, plural, one {קובץ אחד} other {# קבצים}}';

        expect(joinedWords(`\u200e+{added} −{removed} · ${files}`)).toHaveLength(1);
        expect(joinedWords(`\u200e+{added} −{removed}\u200f · ${files}`)).toEqual([]);
        expect(joinedWords('ב-\u200e{folder}\u200e: {count} מתוך {total}')).toHaveLength(1);
        expect(joinedWords('ב-\u200e{folder}\u200e יש {count} קבצים')).toEqual([]);
        expect(joinedWords('השרת ב-\u200e:{port} נעצר')).toEqual([]);
    });

    it('finds two left-to-right words that join each other', () => {
        expect(joinedWords('ב-{name}: \u200e{command}\u200e')).toHaveLength(1);
        expect(joinedWords('ב-{name}\u200f: \u200e{command}\u200e')).toEqual([]);
        expect(joinedWords('\u200e.csv, \u200e.xls או \u200e.xlsx')).toHaveLength(1);
        expect(joinedWords('\u200e.csv\u200f, \u200e.xls או \u200e.xlsx')).toEqual([]);
        expect(joinedWords('מתוך \u200e.works/overlay/\u200e. דבר')).toEqual([]);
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

    it.each(SCHEDULES)('is read from left to right: the schedule in $file', ({ file, place }) => {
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

    it('keep two left-to-right words apart', () => {
        const joined = texts
            .map(({ key, text }) => ({ key, words: joinedWords(text) }))
            .filter(({ words }) => words.length > 0);

        expect(joined).toEqual([]);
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
