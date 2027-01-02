import { describe, expect, it } from 'vitest';

import { buildWorkCliSystemPrompt } from '../prompts.js';

describe('the system prompt of the command line generators', () => {
	const prompt = buildWorkCliSystemPrompt({
		workspacePath: '/tmp/generator/work-1',
		workName: 'City Guides',
		requestPrompt: 'Find walking tours',
		requestName: 'Walking tours',
		existingItemCount: 0,
		targetItems: 10
	});

	it('keeps the agent inside the folder it names', () => {
		expect(prompt).toContain('**Workspace path:** `/tmp/generator/work-1`\nYou are sandboxed to this folder.');
	});

	it('calls the place of the reference data a folder', () => {
		expect(prompt).toContain('The `_meta/` subfolder contains');
	});
});
