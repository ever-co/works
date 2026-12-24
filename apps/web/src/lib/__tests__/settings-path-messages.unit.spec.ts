import { describe, expect, it } from 'vitest';
import { localeNames, textsOf } from './locale-messages';

/**
 * Texts that send the reader to a page of the settings, like "Settings → Connections". The page has
 * to be called what the menu of the settings calls it in that language, or nobody finds it.
 */

const SETTINGS = 'dashboard.settings.title';
const MENU_ENTRY = /^dashboard\.settings\.(tabs|groups)\.[^.]+$/;

/** An arrow points the other way in a language that is read from right to left. */
const ARROW = '\\s*[→←]\\s*';

const LINK_TAGS = /<\/?\w+>/g;

function withoutLinks(text: string): string {
    return text.replace(LINK_TAGS, '');
}

function escaped(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type Texts = Map<string, string>;

/** "Settings → Connections" in the words of the menu in one language. */
function pathInMenu(texts: Texts, entry: string): RegExp {
    const settings = escaped(texts.get(SETTINGS) ?? '');
    const page = escaped(texts.get(entry) ?? '');
    return new RegExp(`${settings}${ARROW}${page}`, 'i');
}

const ENGLISH: Texts = new Map(textsOf('en'));

/** The texts that send the reader to a page, each with the menu entry of that page. */
const DIRECTIONS = [...ENGLISH.keys()]
    .filter((path) => MENU_ENTRY.test(path))
    .flatMap((entry) => {
        const path = pathInMenu(ENGLISH, entry);
        return [...ENGLISH]
            .filter(([, text]) => path.test(withoutLinks(text)))
            .map(([key]) => ({ key, entry }));
    });

describe('a text that sends the reader to a page of the settings', () => {
    it('is found in the language files', () => {
        const entries = DIRECTIONS.map(({ entry }) => entry);

        expect(entries).toContain('dashboard.settings.tabs.connections');
        expect(entries).toContain('dashboard.settings.tabs.environments');
        expect(entries).toContain('dashboard.settings.groups.integrations');
    });

    it.each(localeNames())('names the page as the menu does in %s', (locale) => {
        const texts: Texts = new Map([...ENGLISH, ...textsOf(locale)]);

        const elsewhere = DIRECTIONS.filter(({ key, entry }) => {
            const text = texts.get(key) ?? '';
            const untranslated = text === ENGLISH.get(key);
            return !untranslated && !pathInMenu(texts, entry).test(withoutLinks(text));
        }).map(({ key }) => key);

        expect(elsewhere).toEqual([]);
    });
});
