import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** What a page fills in is a name in the code: "connected as {account}". */
const FILLED_IN = /\{\s*\w+\s*[,}]/g;

/** Words a person may type to find "Sign out": both spellings are fine there. */
const SEARCH_WORDS = /^dashboard\.commandPalette\.commandAliases\./;

describe('the Chinese word for an account', () => {
    const english = textsOf('en').map(([path, text]) => [path, text.replace(FILLED_IN, '')]);
    const naming = new Set(
        english.filter(([, text]) => /\baccounts?\b/i.test(text)).map(([path]) => path),
    );
    const chinese = textsOf('zh').filter(([path]) => !SEARCH_WORDS.test(path));

    it('is 账户 in every text that names one', () => {
        const without = chinese
            .filter(([path]) => naming.has(path))
            .filter(([, text]) => !text.includes('账户'));

        expect(naming.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    it('is spelled the same in every text', () => {
        const otherSpelling = chinese.filter(([, text]) => /帐|账号/.test(text));

        expect(otherSpelling).toEqual([]);
    });
});
