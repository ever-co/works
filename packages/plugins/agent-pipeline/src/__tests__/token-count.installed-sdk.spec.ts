/**
 * The context budget through the installed `tokenx`. The compaction specs mock its count, so only
 * this suite sees an update that counts a conversation differently from what the budget expects.
 */
import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { createPrepareStep } from '../utils/context-compaction.js';

const QUESTION: ModelMessage = { role: 'user', content: 'List the seed trays.' };

describe('the context budget through the installed tokenx', () => {
	it('leaves a conversation that fits the budget alone', () => {
		const prepareStep = createPrepareStep({ maxContextTokens: 1000 });

		expect(prepareStep({ messages: [QUESTION] })).toBeUndefined();
	});

	it('compacts a conversation the count puts over the budget', () => {
		const prepareStep = createPrepareStep({ maxContextTokens: 1000 });
		const longAnswer: ModelMessage = { role: 'assistant', content: 'Seed trays, twelve in stock. '.repeat(400) };

		expect(prepareStep({ messages: [QUESTION, longAnswer] })).toBeDefined();
	});
});
