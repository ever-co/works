import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { JsonSchema } from '@ever-works/plugin';
import { TriggerJobRuntimePlugin } from '../index.js';

/**
 * Until the plugin loads, the settings form reads the schema copy in
 * package.json, so both copies must carry the same labels.
 */
describe('Trigger.dev tenant mode choices', () => {
	const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as {
		everworks: { plugin: { settingsSchema: JsonSchema } };
	};
	const manifestProps = pkg.everworks.plugin.settingsSchema.properties ?? {};
	const pluginProps = new TriggerJobRuntimePlugin().settingsSchema.properties ?? {};

	it('labels each tenant mode as the job runtime settings page names it', () => {
		expect(pluginProps.mode.enum).toEqual(['inherit', 'byo', 'override']);
		expect(pluginProps.mode.oneOf).toEqual([
			{ const: 'inherit', title: 'Inherit (platform default)' },
			{ const: 'byo', title: 'Bring your own credentials' },
			{ const: 'override', title: 'Override provider and credentials' }
		]);
	});

	it('keeps the package.json copy of the mode and credential fields equal to the plugin schema', () => {
		for (const field of ['mode', 'accessToken', 'secretKey', 'projectRef']) {
			expect(manifestProps[field]).toEqual(pluginProps[field]);
		}
	});
});
