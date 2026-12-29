import type { PluginCategory } from '@ever-works/plugin';

/** The page of a category answers "not found" for every word that is no category. */
function pluginSettingsPath(category: PluginCategory): string {
    return `/settings/plugins/${category}`;
}

/** Where a person connects a Git provider again, or saves a token for it. */
export const GIT_SETTINGS_PATH = pluginSettingsPath('git-provider');

/** Where the keys of the AI providers are, with the way to each provider's own account. */
export const AI_SETTINGS_PATH = pluginSettingsPath('ai-provider');

/** Where credits of the platform are bought. */
export const BILLING_SETTINGS_PATH = '/settings/billing';
