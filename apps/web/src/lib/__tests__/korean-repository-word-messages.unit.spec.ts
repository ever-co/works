import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS = /\.(appChecks|appDeploy|appLauncher|appSpec)\./;

/** Names in the code and examples to type: "{repository}", "https://…/owner/repo", "my-repo". */
const NAMES_IN_CODE = /https?:\/\/\S+|\{\s*\w+\s*[,}]|\bowner\/repo-name\b|\bmy-repo\b|\brepo\*/g;

/** "Repository Work" is the name of a kind of Work and stands in English, like "App Work". */
const KIND_OF_WORK = /\bRepository Works?\b/g;

/** These two say what the product is in words of their own and name no repository. */
const WORDED_FREELY = new Set(['onboarding.steps.welcome.description', 'metadata.description']);

function textsToCheck(locale: string): [path: string, text: string][] {
    return textsOf(locale)
        .filter(([path]) => !APP_WORKS.test(path))
        .map(([path, text]) => [path, text.replace(NAMES_IN_CODE, '').replace(KIND_OF_WORK, '')]);
}

describe('the Korean word for a repository', () => {
    const naming = new Set(
        textsToCheck('en')
            .filter(([path]) => !WORDED_FREELY.has(path))
            .filter(([, text]) => /\brepo(s|sitory|sitories)?\b/i.test(text))
            .map(([path]) => path),
    );
    const korean = textsToCheck('ko');

    it('is 저장소 in every text that names one', () => {
        const without = korean
            .filter(([path]) => naming.has(path))
            .filter(([, text]) => !text.includes('저장소'));

        expect(naming.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    /** 모노레포 is a monorepo, a word of its own. */
    it('is never written the English way', () => {
        const otherWord = korean.filter(([, text]) => /리포지[토터]리|(?<!모노)레포/.test(text));

        expect(otherWord).toEqual([]);
    });
});
