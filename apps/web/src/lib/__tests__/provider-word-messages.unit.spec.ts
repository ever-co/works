import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** The one word each of these languages uses for a provider. */
const WORDS: Record<string, RegExp> = {
    ar: /مزود/,
    de: /anbieter/i,
    it: /provider/i,
    ja: /プロバイダー/,
    ko: /제공자/,
    pt: /provedor/i,
    ru: /провайдер/i,
    uk: /постачальник/i,
    zh: /提供商/,
};

/** Words for a provider that some of them used next to it. */
const OTHER_WORDS: Record<string, RegExp> = {
    ar: /مزوّد|الموفّ?ر|موفّ?ر الهوية/,
    de: /provider|bereitsteller/i,
    it: /fornitor[ei](?! di servizi di pagamento)/i,
    ja: /プロバイダ(?!ー)/,
    ko: /공급자|프로바이더|(?<!결제 서비스 )제공업체/,
    pt: /fornecedor/i,
    ru: /поставщик/i,
    uk: /провайдер/i,
    zh: /提供方|提供者|供应商|提供程序/,
};

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS = /\.(appChecks|appDeploy|appLauncher|appSpec)\./;

/** What a page fills in is a name in the code: "{provider}", "<provider>", "providers.md". */
const NAMES_IN_CODE = /\{\s*\w+\s*[,}]|<\/?\w+>|\bproviders\.md\b/g;

/** The company that handles payments has a fixed phrase of its own in some languages. */
const PAYMENT_COMPANY = /payment provider/i;

/** Texts that say it with a verb in some languages, like "a plugin that brings skills". */
const WORDED_FREELY = new Set([
    'dashboard.catalogPage.detail.providedContentNote',
    'dashboard.skillsPage.catalog.emptySubtitle',
]);

function textsToCheck(locale: string): [path: string, text: string][] {
    return textsOf(locale)
        .filter(([path]) => !APP_WORKS.test(path))
        .map(([path, text]) => [path, text.replace(NAMES_IN_CODE, '')]);
}

describe('the word for a provider', () => {
    const namesProvider = new Set(
        textsToCheck('en')
            .filter(([path]) => !WORDED_FREELY.has(path))
            .filter(([, text]) => /\bproviders?\b/i.test(text.replace(PAYMENT_COMPANY, '')))
            .map(([path]) => path),
    );

    it.each(Object.entries(WORDS))('is in every %s text that names one', (locale, word) => {
        const without = textsToCheck(locale)
            .filter(([path]) => namesProvider.has(path))
            .filter(([, text]) => !word.test(text));

        expect(namesProvider.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    it.each(Object.entries(OTHER_WORDS))('is the same in every text in %s', (locale, others) => {
        const texts = textsToCheck(locale).filter(([, text]) => others.test(text));

        expect(texts).toEqual([]);
    });
});
