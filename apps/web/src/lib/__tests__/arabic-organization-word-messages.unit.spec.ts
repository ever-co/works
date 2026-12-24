import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS = /\.(appChecks|appDeploy|appLauncher|appSpec)\./;

/** Names in the code and examples to type: "{organization}", "https://…", "my-organization". */
const NAMES_IN_CODE = /https?:\/\/\S+|\{\s*\w+\s*[,}]|\bmy-organization\b/g;

/** An org chart is "الهيكل التنظيمي", the fixed phrase for how an organization is structured. */
const ORG_CHART = /\borg chart\b/gi;

/** One is how content is arranged, the other a label in English that no page shows. */
const NAMES_NONE = new Set([
    'dashboard.workDetail.generator.categoriesDescription',
    'dashboard.memoryPage.source.orgKb',
]);

/** "منظمة غير ربحية" is the fixed Arabic phrase for a non-profit organization. */
const NON_PROFIT = 'dashboard.newPage.examples.website.nonProfit';

/** Here "منظمة" is an adjective: structured content, structured data. */
const STRUCTURED = [
    'onboarding.steps.welcome.description',
    'dashboard.newPage.chipDescriptions.directory',
    'dashboard.workCreation.kindDescriptions.directory',
];

function textsToCheck(locale: string): [path: string, text: string][] {
    return textsOf(locale)
        .filter(([path]) => !APP_WORKS.test(path))
        .map(([path, text]) => [path, text.replace(NAMES_IN_CODE, '').replace(ORG_CHART, '')]);
}

describe('the Arabic word for an organization', () => {
    const naming = new Set(
        textsToCheck('en')
            .filter(([path]) => !NAMES_NONE.has(path))
            .filter(([, text]) => /\borg(s|ani[sz]ations?)?\b/i.test(text))
            .map(([path]) => path),
    );
    const arabic = textsToCheck('ar');

    it('is مؤسسة in every text that names one, in Ever Works and on GitHub', () => {
        const without = arabic
            .filter(([path]) => naming.has(path))
            .filter(([, text]) => !/مؤسس(ة|ت|ات)/.test(text));

        expect(naming.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    it('is never منظمة, which stays for a non-profit and for structured things', () => {
        const otherMeaning = new Set([NON_PROFIT, ...STRUCTURED]);
        const otherWord = arabic
            .filter(([, text]) => /منظم(ة|ت|ات)/.test(text))
            .filter(([path]) => !otherMeaning.has(path));

        expect(otherWord).toEqual([]);
    });
});
