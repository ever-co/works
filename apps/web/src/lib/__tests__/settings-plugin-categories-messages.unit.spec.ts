import { describeAreaStrings } from './area-strings';

/**
 * The plugin categories of Settings (`dashboard.settings.pluginCategories`), named in the side menu
 * and as the title of each category's page, and the texts of those pages (`dashboard.settings.plugins`).
 * The menu showed the English names the API builds, and 20 categories had no name in the bundles.
 */
describeAreaStrings({
    name: 'Settings plugin categories',
    root: 'dashboard.settings',
    groups: ['pluginCategories', 'plugins'],
    sameAsEnglishIn: {
        'pluginCategories.build': ['de', 'fr', 'nl', 'pt'],
        'pluginCategories.connector': ['nl'],
        'pluginCategories.database': ['nl'],
        'pluginCategories.deployment': ['id', 'nl'],
        'pluginCategories.pipeline': ['de', 'fr', 'id', 'it', 'nl', 'pt', 'th', 'vi'],
        'pluginCategories.screenshot': ['de', 'nl'],
        'plugins.pipelineDefault.autoLabel': ['de', 'fr', 'it'],
    },
    notRendered: ['plugins.configure', 'plugins.noPluginsInCategory', 'plugins.backToCategory'],
    leafCount: 44,
});
