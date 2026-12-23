import { getCapabilityLabel } from '@/lib/utils/plugin-category-icons';

/** The part of a `dashboard.plugins` translator this file needs. */
interface PluginTexts {
    (key: never, values?: never): string;
    has(key: never): boolean;
}

/** Capabilities that name one service each, as `connector-slack`, share one text per family. */
const SERVICE_FAMILIES = [
    { prefix: 'connector-', key: 'connectorFor' },
    { prefix: 'notification-channel-', key: 'notificationChannelFor' },
];

/**
 * A plugin capability's name in the page's language. A capability the bundles do not name yet,
 * such as one a newer plugin brings, keeps its English name.
 */
export function pluginCapabilityName(capability: string, t: PluginTexts): string {
    const key = `capabilities.${capability}` as never;
    if (t.has(key)) {
        return t(key);
    }

    const family = SERVICE_FAMILIES.find(({ prefix }) => capability.startsWith(prefix));
    if (family) {
        const service = getCapabilityLabel(capability.slice(family.prefix.length));
        return t(`capabilities.${family.key}` as never, { service } as never);
    }

    return getCapabilityLabel(capability);
}
