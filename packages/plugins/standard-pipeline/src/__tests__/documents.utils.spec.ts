import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { StepExecutionContext } from '@ever-works/plugin';
import { aiFacadeWithDocuments } from '../utils/documents.utils.js';

const KB_BLOCK = '<kb>\n## Pots (kb:research/pots)\nOnly pots with a {topic} hole.\n</kb>';
const TASK = 'Keep to what the documents say.';
const SCHEMA = z.object({ items: z.array(z.string()) });
const FACADE_OPTIONS = { userId: 'user-1', workId: 'work-1' };
const OPTIONS = { temperature: 0.2, variables: { topic: 'balcony' }, routing: { taskId: 'a-task' } };

function execContextWith(kbPrompt: string | undefined) {
	const askJson = vi.fn().mockResolvedValue({ result: { items: [] } });
	const isConfigured = vi.fn().mockReturnValue(true);
	const execContext = { aiFacade: { askJson, isConfigured }, kbPrompt } as unknown as StepExecutionContext;
	return { askJson, execContext };
}

describe('aiFacadeWithDocuments', () => {
	it('is the step’s own facade when the Work has no documents', () => {
		const { execContext } = execContextWith(undefined);

		expect(aiFacadeWithDocuments(execContext, TASK)).toBe(execContext.aiFacade);
	});

	it('ends the filled-in instruction with the task and the block as it is', async () => {
		const { askJson, execContext } = execContextWith(KB_BLOCK);

		await aiFacadeWithDocuments(execContext, TASK).askJson('Pots for a {topic}.', SCHEMA, OPTIONS, FACADE_OPTIONS);

		expect(askJson).toHaveBeenCalledTimes(1);
		expect(askJson).toHaveBeenCalledWith(
			`Pots for a balcony.\n\n${TASK}\n\n${KB_BLOCK}`,
			SCHEMA,
			{ temperature: 0.2, routing: { taskId: 'a-task' } },
			FACADE_OPTIONS
		);
	});

	it('keeps the other methods of the facade', () => {
		const { execContext } = execContextWith(KB_BLOCK);

		expect(aiFacadeWithDocuments(execContext, TASK).isConfigured()).toBe(true);
	});
});
