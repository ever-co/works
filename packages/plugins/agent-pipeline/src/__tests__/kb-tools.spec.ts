import { describe, it, expect, vi } from 'vitest';
import {
	createKbSearchTool,
	createKbReadTool,
	createKbWriteTool,
	createKbLockTool,
	createKbUnlockTool,
	createKbTools,
	type IKbToolsFacade,
	type KbToolBuilderContext
} from '../tools/kb-tools';
import type { PluginLogger } from '@ever-works/plugin';

function createMockLogger(): PluginLogger {
	return { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
}

function createMockFacade(overrides: Partial<IKbToolsFacade> = {}): IKbToolsFacade {
	return {
		kbSearch: vi.fn().mockResolvedValue({ ok: true, data: { items: [], total: 0 } }),
		kbRead: vi.fn().mockResolvedValue({ ok: true, data: {} }),
		kbWrite: vi.fn().mockResolvedValue({ ok: true, data: { document: {}, action: 'created' as const } }),
		kbLock: vi.fn().mockResolvedValue({ ok: true, data: {} }),
		kbUnlock: vi.fn().mockResolvedValue({ ok: true, data: {} }),
		...overrides
	};
}

function createCtx(overrides: Partial<KbToolBuilderContext> = {}): KbToolBuilderContext {
	return {
		workId: 'work-1',
		userId: 'user-1',
		facade: createMockFacade(),
		logger: createMockLogger(),
		...overrides
	};
}

const toolCallCtx = { toolCallId: 'call_1', messages: [] } as never;

describe('kb-tools (row 36b)', () => {
	describe('createKbSearchTool', () => {
		it('forwards inputs to facade.kbSearch with bound workId / userId', async () => {
			const facade = createMockFacade();
			const tool = createKbSearchTool(createCtx({ facade }));

			const result = await tool.execute!({ q: 'voice', class: 'brand', limit: 5 }, toolCallCtx);

			expect(facade.kbSearch).toHaveBeenCalledWith('work-1', 'user-1', {
				q: 'voice',
				class: 'brand',
				limit: 5
			});
			expect(result).toEqual({ ok: true, data: { items: [], total: 0 } });
		});

		it('returns { ok: false } on facade throw without bubbling the exception', async () => {
			const facade = createMockFacade({
				kbSearch: vi.fn().mockRejectedValue(new Error('boom'))
			});
			const logger = createMockLogger();
			const tool = createKbSearchTool(createCtx({ facade, logger }));

			const result = await tool.execute!({}, toolCallCtx);
			expect(result).toEqual({ ok: false, error: 'boom' });
			expect(logger.warn).toHaveBeenCalled();
		});
	});

	describe('createKbReadTool', () => {
		it('passes idOrPath through to facade.kbRead', async () => {
			const facade = createMockFacade();
			const tool = createKbReadTool(createCtx({ facade }));

			await tool.execute!({ idOrPath: 'brand/voice.md' }, toolCallCtx);

			expect(facade.kbRead).toHaveBeenCalledWith('work-1', 'user-1', 'brand/voice.md');
		});

		it('surfaces facade error as ok:false', async () => {
			const facade = createMockFacade({
				kbRead: vi.fn().mockResolvedValue({ ok: false, error: 'not found' })
			});
			const tool = createKbReadTool(createCtx({ facade }));

			const result = await tool.execute!({ idOrPath: 'ghost' }, toolCallCtx);
			expect(result).toEqual({ ok: false, error: 'not found' });
		});
	});

	describe('createKbWriteTool', () => {
		it('threads generatedByAgentRunId into the upsert payload', async () => {
			const facade = createMockFacade();
			const tool = createKbWriteTool(createCtx({ facade }), 'run-99');

			await tool.execute!(
				{
					path: 'brand/manifesto.md',
					title: 'Brand Manifesto',
					class: 'brand',
					body: 'hello'
				},
				toolCallCtx
			);

			expect(facade.kbWrite).toHaveBeenCalledWith(
				'work-1',
				'user-1',
				expect.objectContaining({
					path: 'brand/manifesto.md',
					title: 'Brand Manifesto',
					class: 'brand',
					body: 'hello',
					generatedByAgentRunId: 'run-99'
				})
			);
		});

		it('omits generatedByAgentRunId when not provided', async () => {
			const facade = createMockFacade();
			const tool = createKbWriteTool(createCtx({ facade }));

			await tool.execute!(
				{
					path: 'brand/voice.md',
					title: 'Brand Voice',
					class: 'brand',
					body: 'hi'
				},
				toolCallCtx
			);

			expect(facade.kbWrite).toHaveBeenCalledWith(
				'work-1',
				'user-1',
				expect.objectContaining({
					generatedByAgentRunId: undefined
				})
			);
		});
	});

	describe('createKbLockTool', () => {
		it('forwards docId + mode to facade.kbLock', async () => {
			const facade = createMockFacade();
			const tool = createKbLockTool(createCtx({ facade }));

			await tool.execute!({ docId: 'd1', mode: 'full' }, toolCallCtx);

			expect(facade.kbLock).toHaveBeenCalledWith('work-1', 'user-1', 'd1', 'full');
		});
	});

	describe('createKbUnlockTool', () => {
		it('forwards docId to facade.kbUnlock', async () => {
			const facade = createMockFacade();
			const tool = createKbUnlockTool(createCtx({ facade }));

			await tool.execute!({ docId: 'd1' }, toolCallCtx);

			expect(facade.kbUnlock).toHaveBeenCalledWith('work-1', 'user-1', 'd1');
		});
	});

	describe('a document that waits for review', () => {
		const written = { id: 'doc-1', path: 'research/prices.md', body: 'Bread costs 4 euros.' };
		const refusal = 'The document "research/prices.md" waits for review by a person, so it was not read.';
		const input = { path: 'research/prices', title: 'Prices', class: 'research' as const, body: written.body };

		const facadeWithReview = () =>
			createMockFacade({
				kbWrite: vi.fn().mockResolvedValue({ ok: true, data: { document: written, action: 'created' } }),
				kbRead: vi.fn().mockResolvedValue({ ok: false, error: refusal, withheldPath: written.path })
			});

		it('is read back by the run that wrote it, by path or by id', async () => {
			const tools = createKbTools(createCtx({ facade: facadeWithReview() }));
			await tools.kb_write.execute!(input, toolCallCtx);

			for (const idOrPath of ['research/prices', 'doc-1']) {
				const result = await tools.kb_read.execute!({ idOrPath }, toolCallCtx);

				expect(result).toEqual({
					ok: true,
					data: written,
					note: 'This is the text as this run wrote it. Other runs do not get it before a person accepts it.'
				});
			}
		});

		it('is not read by another run, which gets the reason', async () => {
			const facade = facadeWithReview();
			await createKbTools(createCtx({ facade })).kb_write.execute!(input, toolCallCtx);
			const otherRun = createKbTools(createCtx({ facade }));

			const result = await otherRun.kb_read.execute!({ idOrPath: 'research/prices' }, toolCallCtx);

			expect(result).toEqual({ ok: false, error: refusal });
		});

		it('gives the document as it stands once a person has accepted it', async () => {
			const accepted = { ...written, body: 'Bread costs 5 euros.' };
			const facade = facadeWithReview();
			const tools = createKbTools(createCtx({ facade }));
			await tools.kb_write.execute!(input, toolCallCtx);
			vi.mocked(facade.kbRead).mockResolvedValue({ ok: true, data: accepted });

			const result = await tools.kb_read.execute!({ idOrPath: 'research/prices' }, toolCallCtx);

			expect(result).toEqual({ ok: true, data: accepted });
		});

		it('stays out when the write failed', async () => {
			const facade = facadeWithReview();
			vi.mocked(facade.kbWrite).mockResolvedValue({ ok: false, error: 'locked' });
			const tools = createKbTools(createCtx({ facade }));
			await tools.kb_write.execute!(input, toolCallCtx);

			const result = await tools.kb_read.execute!({ idOrPath: 'research/prices' }, toolCallCtx);

			expect(result).toEqual({ ok: false, error: refusal });
		});
	});

	describe('createKbTools aggregator', () => {
		it('returns all five tools keyed by canonical kb_* names', () => {
			const tools = createKbTools(createCtx());
			expect(Object.keys(tools).sort()).toEqual(['kb_lock', 'kb_read', 'kb_search', 'kb_unlock', 'kb_write']);
		});

		it('passes generatedByAgentRunId through to the kb_write tool only', async () => {
			const facade = createMockFacade();
			const tools = createKbTools(createCtx({ facade }), 'run-42');

			await tools.kb_write.execute!(
				{
					path: 'brand/x.md',
					title: 'x',
					class: 'brand',
					body: 'b'
				},
				toolCallCtx
			);

			expect(facade.kbWrite).toHaveBeenCalledWith(
				'work-1',
				'user-1',
				expect.objectContaining({ generatedByAgentRunId: 'run-42' })
			);

			// The other tools don't have a generatedByAgentRunId slot — confirm
			// they exist and invoke their facade methods correctly.
			await tools.kb_search.execute!({ q: 'foo' }, toolCallCtx);
			expect(facade.kbSearch).toHaveBeenCalled();
		});
	});
});
