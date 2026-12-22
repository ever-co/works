import { describe, expect, it } from 'vitest';
import { toPluginSettingsSchemaProperty } from '../../api/api-response.types.js';
import type { JsonSchema } from '../json-schema.types.js';
import { labeledChoices } from '../setting-choices.js';

const CHOICES = [
	{ value: 'separate-repo', label: 'Separate repository' },
	{ value: 'data-repo', label: 'Work data repository' }
] as const;

describe('labeledChoices', () => {
	it('keeps the stored values in enum and gives each one its label in oneOf', () => {
		expect(labeledChoices(CHOICES)).toEqual({
			enum: ['separate-repo', 'data-repo'],
			oneOf: [
				{ const: 'separate-repo', title: 'Separate repository' },
				{ const: 'data-repo', title: 'Work data repository' }
			]
		});
	});

	it('hands the labels to the settings form with the values unchanged', () => {
		const schema: JsonSchema = { type: 'string', ...labeledChoices(CHOICES) };

		const property = toPluginSettingsSchemaProperty(schema);

		expect(property.enum).toEqual(['separate-repo', 'data-repo']);
		const labels = property.oneOf?.map((branch) => [branch.const, branch.title]);
		expect(labels).toEqual([
			['separate-repo', 'Separate repository'],
			['data-repo', 'Work data repository']
		]);
	});
});
