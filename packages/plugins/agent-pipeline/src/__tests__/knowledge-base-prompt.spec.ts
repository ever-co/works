import { describe, expect, it, vi } from 'vitest';
import { AgentPipelinePlugin } from '../agent-pipeline.plugin';

const KB_BLOCK = '<kb>\n## Voice (kb:brand/voice)\nCall every reader {workName}, never "user".\n</kb>';

/** Runs the generation up to its first model request, which is refused, and returns that request. */
async function firstModelRequest(kbPrompt: string | undefined, skillsPrompt?: string) {
	const fetch = vi.fn().mockResolvedValue(new Response('{"error":{"message":"stop here"}}', { status: 400 }));
	const plugin = new AgentPipelinePlugin();
	const run = (plugin as unknown as { runAgentGeneration: (...args: unknown[]) => Promise<unknown> })
		.runAgentGeneration;
	const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
	const generation = run.call(plugin, {
		providerConfig: {
			routing: {},
			defaultModel: 'test-model',
			providerId: 'test',
			providerName: 'Test',
			baseUrl: 'https://ai.example.com/v1',
			apiKey: 'test-key',
			fetch
		},
		workspacePath: '/tmp/workspace',
		execContext: {
			aiFacade: { resolveModelContextLength: vi.fn().mockResolvedValue(128_000) },
			searchFacade: {},
			contentExtractorFacade: {},
			kbPrompt,
			skillsPrompt
		},
		facadeOptions: { userId: 'user-1', workId: 'work-1' },
		work: { id: 'work-1', name: 'Balcony pots', slug: 'balcony-pots' },
		request: { prompt: 'Pots for a small balcony' },
		existing: { items: [], categories: [], tags: [], brands: [] },
		onProgress: undefined,
		signal: new AbortController().signal,
		logger,
		tokenAccumulator: { addParent: vi.fn(), addWorker: vi.fn() },
		onLogEntry: undefined,
		processedReferences: []
	});
	await generation.catch(() => undefined);

	const body = JSON.parse(fetch.mock.calls[0][1].body);
	return body.messages as { role: string; content: string }[];
}

describe('agent pipeline and the Knowledge Base of the Work', () => {
	it('sends the Knowledge Base text to the model, as it is', async () => {
		const [system] = await firstModelRequest(KB_BLOCK);

		expect(system.role).toBe('system');
		expect(system.content.endsWith(`\n\n${KB_BLOCK}`)).toBe(true);
	});

	it('sends the same system prompt as before without one', async () => {
		const [withText] = await firstModelRequest(KB_BLOCK);
		const [without] = await firstModelRequest(undefined);

		expect(withText.content).toBe(`${without.content}\n\n${KB_BLOCK}`);
	});
});

describe('agent pipeline and the Skills switched on for the generation', () => {
	it('sends the Skills to the model before the Knowledge Base text', async () => {
		const skills = '<skill slug="house-style">Short sentences.</skill>';
		const [withSkills] = await firstModelRequest(KB_BLOCK, skills);
		const [without] = await firstModelRequest(undefined);

		expect(withSkills.content).toBe(`${without.content}\n\n${skills}\n\n${KB_BLOCK}`);
	});
});
