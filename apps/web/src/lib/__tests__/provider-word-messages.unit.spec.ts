import { describe, expect, it } from 'vitest';
import { readLocaleBundle } from './locale-messages';

type Tree = { [key: string]: string | Tree };

/** Words for a provider that some languages used next to the one most of their texts use. */
const OTHER_WORDS: Record<string, RegExp> = {
    ar: /مزوّد|موفّ?ر الهوية/,
    de: /provider/i,
    it: /fornitor[ei](?! di servizi di pagamento)/i,
    ja: /プロバイダ(?!ー)/,
    ko: /공급자|프로바이더|(?<!결제 서비스 )제공업체/,
    pt: /fornecedor/i,
    ru: /поставщик/i,
    uk: /провайдер/i,
    zh: /提供方|提供者|供应商/,
};

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS =
    /^dashboard\.workDetail\.(appDeploy|appLauncher|settings\.appSpec|qualityGates\.appChecks)\./;

/** What a page fills in is a name in the code: "{provider}", "<provider>", "providers.md". */
const NAMES_IN_CODE = /\{\s*\w+\s*[,}]|<\/?\w+>|\bproviders\.md\b/g;

function textsOf(node: Tree, prefix = ''): [path: string, text: string][] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        return textsOf(value, `${path}.`);
    });
}

describe('the word for a provider', () => {
    it.each(Object.entries(OTHER_WORDS))('is the same in every text in %s', (locale, others) => {
        const texts = textsOf(readLocaleBundle(locale) as Tree)
            .filter(([path]) => !APP_WORKS.test(path))
            .filter(([, text]) => others.test(text.replace(NAMES_IN_CODE, '')));

        expect(texts).toEqual([]);
    });
});
