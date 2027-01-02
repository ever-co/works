import type { PluginContext } from '../contracts/plugin-context.interface.js';
import type {
	PluginSettings,
	ResolvedSetting,
	ResolvedSettings,
	SettingScope,
	SettingSource
} from '../settings/settings.types.js';
import { createMockPluginContext, type MockPluginContextOptions } from './mock-plugin-context.js';

/** The values saved at each settings level of one plugin. */
export type SettingsLevels = Readonly<Partial<Record<SettingSource, PluginSettings>>>;

/**
 * The levels a read sees, highest first. A plugin's shared context knows no
 * member or Work of its own, so a Work read never sees the member's level and
 * a member read never sees the Work's, as on the host.
 */
const WORK_READ: readonly SettingSource[] = ['work', 'admin', 'env', 'platform', 'default'];
const MEMBER_READ: readonly SettingSource[] = ['user', 'admin', 'env', 'platform', 'default'];
const INSTALLATION_READ: readonly SettingSource[] = ['admin', 'env', 'platform', 'default'];

function levelsReadFor(scope?: SettingScope): readonly SettingSource[] {
	if (scope === 'work') {
		return WORK_READ;
	}
	if (scope === 'user') {
		return MEMBER_READ;
	}
	return INSTALLATION_READ;
}

function isInstallationFallback(source: SettingSource): boolean {
	return source === 'env' || source === 'platform' || source === 'default';
}

function resolveLevels(levels: SettingsLevels, order: readonly SettingSource[]): ResolvedSettings {
	const resolved = new Map<string, ResolvedSetting>();
	for (const source of order) {
		for (const [key, value] of Object.entries(levels[source] ?? {})) {
			const isSet = value !== undefined;
			if (isSet && !resolved.has(key)) {
				resolved.set(key, { key, value, source, isFallback: isInstallationFallback(source) });
			}
		}
	}
	return Object.fromEntries(resolved);
}

function valuesOf(resolved: ResolvedSettings): PluginSettings {
	const values: PluginSettings = {};
	for (const [key, setting] of Object.entries(resolved)) {
		values[key] = setting.value;
	}
	return values;
}

/**
 * A mock context whose `getSettings` and `getResolvedSettings` resolve each key
 * through the levels a read for that scope sees, the way the host resolves a
 * plugin's shared context: Work, member, admin, env, Ever Platform, default.
 * The scope id is not checked.
 */
export function createLayeredSettingsContext(
	levels: SettingsLevels,
	options: MockPluginContextOptions = {}
): PluginContext {
	const context = createMockPluginContext(options);
	const read = (scope?: SettingScope): ResolvedSettings => resolveLevels(levels, levelsReadFor(scope));

	return {
		...context,
		getSettings: (scope?: SettingScope) => Promise.resolve(valuesOf(read(scope))),
		getResolvedSettings: (scope?: SettingScope) => Promise.resolve(read(scope))
	};
}
