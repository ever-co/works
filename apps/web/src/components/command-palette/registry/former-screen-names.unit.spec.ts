import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import { FORMER_SCREEN_NAMES } from './former-screen-names';
import { screensFor } from './screens';
import { buildPaletteSections } from './sections';
import type { PaletteCommandContext, PaletteTranslator } from './types';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => '/',
}));

const WORK_PAGE = '/works/11111111-1111-4111-8111-111111111111';
const screens = screensFor(WORK_PAGE);

function foundScreens(locale: string, query: string): string[] {
    const translator = createTranslator({ locale, messages: localeMessages(locale) });
    const sections = buildPaletteSections({
        t: translator as unknown as PaletteTranslator,
        locale,
        query,
        filter: null,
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

    it('does not offer a former name of another language', () => {
        expect(foundScreens('en', 'Werke')).toEqual([]);
    });
});
