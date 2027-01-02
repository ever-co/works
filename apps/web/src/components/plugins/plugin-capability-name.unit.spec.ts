import { createTranslator } from 'next-intl';
import { ALL_PLUGIN_CAPABILITIES } from '@ever-works/plugin';
import { describe, expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { getCapabilityLabel, HIDDEN_CAPABILITIES } from '@/lib/utils/plugin-category-icons';
import { pluginCapabilityName } from './plugin-capability-name';

const german = createTranslator({
    locale: 'de',
    messages: localeMessages('de'),
    namespace: 'dashboard.plugins',
});

/** The German name is the English word itself. */
const SAME_IN_GERMAN = ['screenshot', 'pipeline', 'git-provider', 'build'];

describe('pluginCapabilityName', () => {
    it('has a translated name for every capability the platform shows', () => {
        const shown = ALL_PLUGIN_CAPABILITIES.filter(
            (capability) => !HIDDEN_CAPABILITIES.has(capability),
        );
        const unnamed = shown.filter(
            (capability) =>
                pluginCapabilityName(capability, german) === getCapabilityLabel(capability),
        );
        expect(unnamed.sort()).toEqual([...SAME_IN_GERMAN].sort());
    });
});
