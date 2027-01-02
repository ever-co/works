import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import { PLUGIN_CATEGORIES } from '@ever-works/plugin';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { pluginCategoryName } from './plugin-category-name';

function settingsTexts(locale: string) {
    return createTranslator({
        locale,
        messages: localeMessages(locale),
        namespace: 'dashboard.settings',
    });
}

describe('pluginCategoryName', () => {
    it('names a plugin category in the page language', () => {
        const t = settingsTexts('de');

        expect(pluginCategoryName('database', t, 'Database')).toBe('Datenbanken');
        expect(pluginCategoryName('dns', t, 'Dns')).toBe('DNS-Anbieter');
        expect(pluginCategoryName('git-provider', t, 'Git Providers')).toBe('Git-Anbieter');
    });

    it('keeps the given name for a category the texts do not name yet', () => {
        const t = settingsTexts('de');

        expect(pluginCategoryName('quantum-relay', t, 'Quantum Relay')).toBe('Quantum Relay');
    });

    it('names every category a plugin can declare', () => {
        const t = settingsTexts('en');
        const unnamed = PLUGIN_CATEGORIES.filter((category) => {
            const name = pluginCategoryName(category, t, '');
            return name === '';
        });

        expect(unnamed).toEqual([]);
    });
});
