'use client';

import { useState } from 'react';
import { UserPlugin, PluginCategory } from '@/lib/api/plugins';
import { getCategoryLabel } from '@/lib/utils/plugin-category-icons';
import { PluginSearchBar } from './PluginSearchBar';
import { PluginCategoryFilter } from './PluginCategoryFilter';
import { PluginGrid } from './PluginGrid';
import { usePluginNames, type PluginNames } from './use-plugin-names';

interface PluginsListProps {
    plugins: UserPlugin[];
    categories?: PluginCategory[];
    capabilities?: string[];
    /**
     * Pre-fills the search, so a link can open this page already narrowed —
     * e.g. the capability catalogue's "Connect" link for a missing capability.
     */
    initialQuery?: string;
}

function sortPlugins(a: UserPlugin, b: UserPlugin): number {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    if (a.installed !== b.installed) return a.installed ? -1 : 1;
    return a.name.localeCompare(b.name);
}

/** People search by the name on the screen, and by the English one they may know from elsewhere. */
function searchableNames(plugin: UserPlugin, names: PluginNames): string[] {
    return [
        names.categoryName(plugin.category),
        ...plugin.capabilities.map(names.categoryName),
        ...plugin.capabilities.map(names.capabilityName),
        getCategoryLabel(plugin.category),
        ...plugin.capabilities.map(getCategoryLabel),
    ];
}

/** Lower-casing a Turkish "İ" leaves a separate dot behind, which nobody types. */
function toSearchText(text: string): string {
    return text.toLowerCase().replaceAll('i\u0307', 'i');
}

function matchesSearch(plugin: UserPlugin, query: string, names: PluginNames): boolean {
    const texts = [plugin.name, plugin.description ?? '', ...searchableNames(plugin, names)];
    return toSearchText(texts.join(' ')).includes(query);
}

export function PluginsList({ plugins, categories = [], initialQuery = '' }: PluginsListProps) {
    const names = usePluginNames();
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
    const [showEnabledOnly, setShowEnabledOnly] = useState(false);
    const [searchQuery, setSearchQuery] = useState(initialQuery);

    // Capture initial sort order once — prevents cards jumping when toggling a plugin.
    // Order refreshes on full page navigation.
    const [initialOrder] = useState(() => {
        const sorted = [...plugins].sort(sortPlugins);
        return new Map(sorted.map((p, i) => [p.pluginId, i]));
    });

    const pluginMap = new Map(plugins.map((p) => [p.pluginId, p]));
    const stablePlugins = [...initialOrder.entries()]
        .sort(([, a], [, b]) => a - b)
        .map(([id]) => pluginMap.get(id))
        .filter((p): p is UserPlugin => p != null);

    const normalizedQuery = toSearchText(searchQuery.trim());

    const filteredPlugins = stablePlugins.filter((plugin) => {
        if (selectedCategory && plugin.category !== selectedCategory) return false;
        if (showEnabledOnly && !plugin.enabled) return false;
        if (normalizedQuery && !matchesSearch(plugin, normalizedQuery, names)) return false;
        return true;
    });

    // Show flat grid when searching or filtering by category; grouped otherwise.
    const grouped = !normalizedQuery && !selectedCategory;

    return (
        <div className="space-y-5">
            <PluginSearchBar value={searchQuery} onChange={setSearchQuery} />

            <PluginCategoryFilter
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                showEnabledOnly={showEnabledOnly}
                onToggleEnabledOnly={setShowEnabledOnly}
            />

            <PluginGrid
                plugins={filteredPlugins}
                grouped={grouped}
                searchQuery={searchQuery.trim()}
                onClearSearch={() => setSearchQuery('')}
            />
        </div>
    );
}
