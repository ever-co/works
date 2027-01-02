/** The part of a `dashboard.settings` translator this file needs. */
interface SettingsTexts {
    (key: never): string;
    has(key: never): boolean;
}

/**
 * A plugin category's name in the page's language. A category the bundles do not name yet, such
 * as one a newer plugin brings, keeps `fallback`: the English name the API or the web gives it.
 */
export function pluginCategoryName(category: string, t: SettingsTexts, fallback: string): string {
    const key = `pluginCategories.${category}` as never;
    if (!t.has(key)) {
        return fallback;
    }
    return t(key);
}
