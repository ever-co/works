import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';
import { isOnlyTheProductWord, namesTheProduct } from './product-word';

/** English texts where the word is the verb, or work in its ordinary sense. */
const NOT_THE_PRODUCT = new Set([
    'dashboard.agentsPage.readyMade.agents.starter-planner.description',
    'dashboard.appLauncher.lineTeams',
    'dashboard.approvals.held.problem.paused',
    'dashboard.missionDetail.team.viaWork',
    'dashboard.settings.admin.everId.checkOk',
    'dashboard.settings.fleet.killSwitch.stoppedBody',
    'dashboard.settings.security.signedInPlaces.confirmOneBody',
    'onboarding.setup.connect.description',
]);

/** Groups no other translation check reads, so an English text left in them is caught here. */
const READ_ONLY_HERE = [
    'anonymousAccount.',
    'dashboard.aiChat.capabilities.',
    'dashboard.appLauncher.',
    'dashboard.meetingDetail.',
    'dashboard.settings.data.',
    'dashboard.settings.notifications.',
    'dashboard.workList.',
    'dashboard.workPlugins.',
    'layout.',
];

type Tree = { [key: string]: string | Tree };

function childPath(prefix: string, key: string): string {
    if (prefix === '') {
        return key;
    }
    return `${prefix}.${key}`;
}

function entriesOf(node: Tree, prefix: string): Array<[path: string, text: string]> {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = childPath(prefix, key);
        if (typeof value === 'string') {
            return [[path, value]];
        }
        return entriesOf(value, path);
    });
}

function textsOf(locale: string): Map<string, string> {
    return new Map(entriesOf(readLocaleBundle(locale) as Tree, ''));
}

function isReadOnlyHere(path: string): boolean {
    return READ_ONLY_HERE.some((group) => path.startsWith(group));
}

const TRANSLATED_LOCALES = localeNames().filter((locale) => locale !== 'en');
const ENGLISH = textsOf('en');
const PRODUCT_TEXTS = [...ENGLISH].filter(([path, text]) => {
    return namesTheProduct(text) && !NOT_THE_PRODUCT.has(path);
});

describe('the product word Work', () => {
    it('is still in the English texts listed as exceptions', () => {
        const outdated = [...NOT_THE_PRODUCT].filter((path) => {
            return !namesTheProduct(ENGLISH.get(path) ?? '');
        });

        expect(outdated).toEqual([]);
    });

    it.each(TRANSLATED_LOCALES)('stays in every text of %s that names a Work', (locale) => {
        const texts = textsOf(locale);
        const withoutTheWord = PRODUCT_TEXTS.map(([path]) => path).filter((path) => {
            const text = texts.get(path);
            return text !== undefined && !namesTheProduct(text);
        });

        expect(withoutTheWord).toEqual([]);
    });

    it.each(TRANSLATED_LOCALES)('is not the only thing translated into %s', (locale) => {
        const texts = textsOf(locale);
        const leftInEnglish = PRODUCT_TEXTS.filter(([path, english]) => {
            const isLeftInEnglish = texts.get(path) === english && !isOnlyTheProductWord(english);
            return isLeftInEnglish && isReadOnlyHere(path);
        });

        expect(leftInEnglish).toEqual([]);
    });
});
