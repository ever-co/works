import { describe, expect, it } from 'vitest';
import { buildWorkCliSystemPrompt } from '../../cli-pipeline/prompts.js';
import { ITEM_SCHEMA_PROMPT_TEXT } from '../item-schema.js';

describe('item schema prompt text', () => {
	it('describes the optional relations field with every relation type the templates show', () => {
		expect(ITEM_SCHEMA_PROMPT_TEXT).toContain('"relations"');
		for (const type of [
			'alternative_to',
			'open_source_alternative_to',
			'competitor_of',
			'integrates_with',
			'built_on',
			'fork_of',
			'replaces'
		]) {
			expect(ITEM_SCHEMA_PROMPT_TEXT).toContain(`\`${type}\``);
		}
		expect(ITEM_SCHEMA_PROMPT_TEXT).toContain('Never guess a relation');
		// The example's invented products must not end up on real items.
		expect(ITEM_SCHEMA_PROMPT_TEXT).toContain('Example of the format only (invented products, never copy them)');
		// Relations stay optional: the required fields are unchanged.
		expect(ITEM_SCHEMA_PROMPT_TEXT).toContain('Required fields: name, description, source_url, category\n');
	});

	it('reaches the CLI pipelines, with where to find the slugs an `item` relation may use', () => {
		const prompt = buildWorkCliSystemPrompt({
			workspacePath: '/tmp/work',
			workName: 'Flowbase',
			existingItemCount: 0,
			targetItems: 10
		});
		expect(prompt).toContain('### Relations');
		expect(prompt).toContain('use a slug from `_meta/existing-items.jsonl`');
		// The platform reads a new item's slug from its `slug` field (or its name), never from the file name.
		expect(prompt).toContain('set its `slug` to its file name without `.json`');
		expect(prompt).not.toMatch(/\{itemSchemaText\}/);
	});
});
