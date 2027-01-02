import { describe, expect, it } from 'vitest';
import type { AbstractIntlMessages } from 'next-intl';
import { readLocaleBundle } from './locale-messages';

interface DeployWords {
    /** Words this language used for deploying next to its own one. */
    refused: RegExp;
    installation: RegExp;
}

const WORDS: Record<string, DeployWords> = {
    de: { refused: /deploy/i, installation: /installation/i },
    es: { refused: /\bimplement|deploy/i, installation: /instalaci[oó]n/i },
    he: { refused: /deploy|מפריס|מפורס|הפעל מחדש/i, installation: /התקנה/ },
    id: { refused: /penerapan|deploy/i, installation: /instalasi/i },
    it: { refused: /deploy/i, installation: /installazione/i },
    pt: { refused: /\bimplement|deploy/i, installation: /instalação/i },
};

// The lead of the App Works writes the texts of this tab.
const LEFT_OUT = 'dashboard.workDetail.appDeploy.';

const DEPLOYING = /deploy/i;
// Where people connect their own clusters and providers, to put their sites online.
const DEPLOYMENT_SETTINGS = /\bdeployment settings\b/i;
const THIS_INSTALLATION = /\b(?:this|same Ever Works|your own) deployment\b/i;
// One time a website was put online, in the list a person goes back from.
const ONE_TIME_ONLINE = new Set(['actions.deploy.goBack.versionUnknown']);

function textsOf(messages: AbstractIntlMessages, prefix = ''): [string, string][] {
    return Object.entries(messages).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        return textsOf(value as AbstractIntlMessages, `${path}.`);
    });
}

const ENGLISH = new Map(textsOf(readLocaleBundle('en')));

function textsWhereEnglishSays(locale: string, english: RegExp): [string, string][] {
    return textsOf(readLocaleBundle(locale))
        .filter(([path]) => !path.startsWith(LEFT_OUT))
        .filter(([path]) => english.test(ENGLISH.get(path) ?? ''));
}

describe.each(Object.entries(WORDS))('the words for deploying in %s', (locale, words) => {
    it('uses one word for putting a site online', () => {
        const otherWords = textsWhereEnglishSays(locale, DEPLOYING)
            .filter(([, text]) => words.refused.test(text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(otherWords).toEqual([]);
    });

    it('calls the place where the app itself runs an installation', () => {
        const texts = textsWhereEnglishSays(locale, THIS_INSTALLATION).filter(
            ([path]) => !ONE_TIME_ONLINE.has(path),
        );
        const otherWords = texts
            .filter(([, text]) => !words.installation.test(text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(texts.length).toBeGreaterThan(0);
        expect(otherWords).toEqual([]);
    });

    it('does not call the settings for deploying the settings of an installation', () => {
        const texts = textsWhereEnglishSays(locale, DEPLOYMENT_SETTINGS);
        const mixedUp = texts
            .filter(([, text]) => words.installation.test(text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(texts.length).toBeGreaterThan(0);
        expect(mixedUp).toEqual([]);
    });
});
