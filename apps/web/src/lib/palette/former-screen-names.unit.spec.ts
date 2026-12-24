import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import { screensFor } from '@/components/command-palette/registry/screens';
import { buildPaletteSections } from '@/components/command-palette/registry/sections';
import type {
    PaletteCommandContext,
    PaletteTranslator,
} from '@/components/command-palette/registry/types';
import { ENGLISH_SCREEN_NAMES } from './english-screen-names';
import { FORMER_SCREEN_NAMES } from './former-screen-names';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => '/',
}));

const WORK_PAGE = '/works/11111111-1111-4111-8111-111111111111';
const screens = screensFor(WORK_PAGE, { fleetHubEnabled: true });

// A language has thousands of texts, so each one is read and merged only once.
const messagesByLocale = new Map(localeNames().map((name) => [name, localeMessages(name)]));

function messagesOf(locale: string): ReturnType<typeof localeMessages> {
    return messagesByLocale.get(locale) ?? localeMessages(locale);
}

function foundScreens(locale: string, query: string): string[] {
    const translator = createTranslator({ locale, messages: messagesOf(locale) });
    const sections = buildPaletteSections({
        t: translator as unknown as PaletteTranslator,
        locale,
        query,
        filter: 'screen',
        commandContext: {} as PaletteCommandContext,
        commands: [],
        screens,
        recents: [],
        response: null,
        settled: false,
    });
    const screenSection = sections.find((section) => section.kind === 'screen');
    return (screenSection?.rows ?? []).map((row) => row.key.replace('screen:', ''));
}

function screenTitle(locale: string, screenId: string): string {
    const translator = createTranslator({ locale, messages: messagesOf(locale) });
    const screen = screens.find(({ id }) => id === screenId);
    return screen?.title(translator as unknown as PaletteTranslator) ?? '';
}

function textsOf(messages: object, prefix = ''): [string, string][] {
    return Object.entries(messages).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        if (typeof value !== 'object' || value === null) {
            return [];
        }
        return textsOf(value, `${path}.`);
    });
}

const formerNames = Object.entries(FORMER_SCREEN_NAMES).flatMap(([locale, byScreen]) =>
    Object.entries(byScreen).flatMap(([screenId, names]) =>
        names.map((name) => ({ locale, screenId, name })),
    ),
);

describe('former names of the palette screens', () => {
    it('lists only languages and screens that exist', () => {
        const screenIds = screens.map((screen) => screen.id);
        for (const { locale, screenId } of formerNames) {
            expect(localeNames()).toContain(locale);
            expect(screenIds).toContain(screenId);
        }
    });

    it.each(formerNames)('$locale: "$name" still finds $screenId', ({ locale, screenId, name }) => {
        expect(foundScreens(locale, name)).toContain(screenId);
    });

    it.each(formerNames)('$locale: $screenId is not called "$name" again', (former) => {
        expect(screenTitle(former.locale, former.screenId)).not.toBe(former.name);
    });

    // On a button "Deploy" is a verb, "Worker" is also a program of a Fleet computer and "Memory"
    // the memory of one, so these words may stand elsewhere.
    const otherMeanings = ['work.deploy', 'work.generator', 'work.kb'];
    // The English "Works" of this message is a verb.
    const verbPath = 'dashboard.settings.admin.everId.checkOk';
    const englishTexts = textsOf(messagesOf('en'));
    const nouns = formerNames.filter(({ screenId }) => !otherMeanings.includes(screenId));

    it.each(nouns)('$locale: no other label says "$name" for $screenId', (former) => {
        const englishTitle = screenTitle('en', former.screenId);
        const translated = new Map(textsOf(messagesOf(former.locale)));
        const oldLabels = englishTexts
            .filter(([, text]) => text === englishTitle)
            .map(([path]) => path)
            .filter((path) => path !== verbPath)
            .filter((path) => translated.get(path) === former.name);

        expect(oldLabels).toEqual([]);
    });

    it('has the English name every screen has today', () => {
        const names = screens.map(({ id }) => [id, screenTitle('en', id)]);
        expect(ENGLISH_SCREEN_NAMES).toEqual(Object.fromEntries(names));
    });

    it.each(localeNames())('%s: the English name finds every screen', (locale) => {
        for (const { id } of screens) {
            expect(foundScreens(locale, ENGLISH_SCREEN_NAMES[id])).toContain(id);
        }
    });

    it('does not offer a former name of another language', () => {
        expect(foundScreens('en', 'Werke')).toEqual([]);
    });
});
