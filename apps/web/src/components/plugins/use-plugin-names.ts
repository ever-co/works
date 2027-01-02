import { useTranslations } from 'next-intl';
import { pluginCategoryName } from '@/components/settings/plugin-category-name';
import { pluginCapabilityName } from './plugin-capability-name';

/** The text for each kind of paid use that a spend row or a run receipt names. */
const USAGE_KEYS: Record<string, string> = {
    ai: 'categories.ai',
    mcp: 'categories.mcp',
    search: 'capabilities.search',
    screenshot: 'capabilities.screenshot',
    extractor: 'categories.content',
    email: 'capabilities.email-outbound',
    notification_channel: 'capabilities.notification-channel',
    metrics: 'capabilities.metrics-provider',
    build: 'capabilities.build',
    upstream_contribution: 'capabilities.upstream-contribution',
};

export interface PluginNames {
    /** Also names a capability that is asked for by its category, as `ai-provider` is. */
    categoryName: (category: string) => string;
    capabilityName: (capability: string) => string;
    usageName: (usage: string) => string;
}

/** The names of plugin categories, capabilities and kinds of use, in the language of the page. */
export function usePluginNames(): PluginNames {
    const tSettings = useTranslations('dashboard.settings');
    const tPlugins = useTranslations('dashboard.plugins');

    function capabilityName(capability: string): string {
        return pluginCapabilityName(capability, tPlugins);
    }

    function categoryName(category: string): string {
        return pluginCategoryName(category, tSettings, capabilityName(category));
    }

    function usageName(usage: string): string {
        const key = USAGE_KEYS[usage];
        if (!key) {
            return usage;
        }
        return tPlugins(key as never);
    }

    return { categoryName, capabilityName, usageName };
}
