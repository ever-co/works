import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS = /\.(appChecks|appDeploy|appLauncher|appSpec)\./;

/** What a page fills in, and the field of an example in JSON: "{tokens}", '"token": "..."'. */
const NAMES_IN_CODE = /\{\s*\w+\s*[,}]|"token":/g;

function textsToCheck(locale: string): [path: string, text: string][] {
    return textsOf(locale)
        .filter(([path]) => !APP_WORKS.test(path))
        .map(([path, text]) => [path, text.replace(NAMES_IN_CODE, '')]);
}

describe('the Chinese word for a token', () => {
    const naming = new Set(
        textsToCheck('en')
            .filter(([, text]) => /\btokens?\b/i.test(text))
            .map(([path]) => path),
    );
    const chinese = textsToCheck('zh');

    it('is 令牌 in every text that names one, for a model and for access', () => {
        const without = chinese
            .filter(([path]) => naming.has(path))
            .filter(([, text]) => !text.includes('令牌'));

        expect(naming.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    it('is never left in English', () => {
        const english = chinese.filter(([, text]) => /\btokens?\b/i.test(text));

        expect(english).toEqual([]);
    });
});
