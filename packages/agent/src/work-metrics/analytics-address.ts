import isEqual from 'lodash/isEqual';
import type { JsonSchema } from '@ever-works/plugin';

type Settings = Record<string, unknown>;

function settingKeys(
    schema: JsonSchema | undefined,
    matches: (property: JsonSchema) => boolean,
): string[] {
    const properties = Object.entries(schema?.properties ?? {});
    return properties.filter(([, property]) => matches(property)).map(([key]) => key);
}

/** The settings that say where a plugin sends its requests. */
export function addressSettingKeys(schema: JsonSchema | undefined): string[] {
    return settingKeys(schema, (property) => property.format === 'uri');
}

/** Whether a secret the plugin would send was saved outside the Work. */
export function usesInheritedSecret(
    schema: JsonSchema | undefined,
    workSettings: Settings,
    inheritedSettings: Settings,
): boolean {
    const secretKeys = settingKeys(schema, (property) => property['x-secret'] === true);
    return secretKeys.some((key) => {
        const inherited = inheritedSettings[key];
        // A plugin may fall back to the installation's own key when the Work leaves it empty.
        if (!workSettings[key]) return Boolean(inherited);
        return isEqual(workSettings[key], inherited);
    });
}
