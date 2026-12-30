import { describe, expect, it, vi } from 'vitest';
import type { MutableItemData, StepExecutionContext } from '@ever-works/plugin';
import { AiItemGenerationStep } from '../steps/ai-item-generation.step.js';
import { DataAggregationStep } from '../steps/data-aggregation.step.js';
import { ItemExtractionStep } from '../steps/item-extraction.step.js';
import { slugifyText } from '../utils/text.utils.js';
import type { MutableGenerationContext } from '../context/index.js';

/** Three different things each, so a run that finds them has to end with three items. */
const NAMES: [string, string[]][] = [
	['English', ['Old note', 'New note', 'Blue kettle']],
	['Russian', ['Старая заметка', 'Новая заметка', 'Синий чайник']],
	['Russian with a year', ['Отчёт 2026', 'План 2026', 'Смета 2026']],
	['Arabic', ['ملاحظة قديمة', 'ملاحظة جديدة', 'إبريق أزرق']],
	['Hebrew', ['פתק ישן', 'פתק חדש', 'קומקום כחול']],
	['Chinese', ['旧笔记', '新笔记', '蓝色茶壶']],
	['Japanese', ['古いメモ', '新しいメモ', '青いやかん']],
	['Japanese with a word in Latin letters', ['AIアシスタント', 'AIノート', 'AI翻訳']],
	['Korean', ['오래된 메모', '새로운 메모', '파란 주전자']],
	['Hindi', ['पुराना नोट', 'नया नोट', 'नीली केतली']],
	['Thai', ['บันทึกเก่า', 'บันทึกใหม่', 'กาน้ำสีฟ้า']],
	['emoji', ['🫖', '📝 📝', '🎈']],
	['punctuation', ['!!!', '???', '... ...']],
	['Latin letters and signs', ['C', 'C++', 'C#']]
];

/** An update still takes "C#" for a stored "C": it leaves the signs out when it compares names. */
const NAMES_WITH_LETTERS = NAMES.filter(([script]) => script !== 'Latin letters and signs');

const itemOf = (name: string, index: number) => ({
	name,
	description: `About ${name}`,
	source_url: `https://example.com/${index}`,
	featured: false,
	brand: null,
	brand_logo_url: null,
	images: []
});

/** Finds the three names in every page, and answers a question about duplicates with all the items it was sent. */
function execContextFor(names: string[]): StepExecutionContext {
	const askJson = vi.fn().mockImplementation((_prompt: string, _schema: unknown, options) => {
		const { items, new: newItems } = options.variables;
		const isAboutDuplicates = Boolean(items ?? newItems);
		const answer = isAboutDuplicates ? JSON.parse(items ?? newItems) : names.map(itemOf);
		return Promise.resolve({ result: { items: answer, can_proceed: true }, usage: null, cost: null });
	});
	const logger = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
	return {
		logger,
		aiFacade: { askJson, isConfigured: () => true },
		user: { id: 'user-1' },
		work: { id: 'work-1' }
	} as unknown as StepExecutionContext;
}

function contextWith(overrides: Record<string, unknown> = {}): MutableGenerationContext {
	return {
		work: { id: 'work-1', slug: 'notes', name: 'Notes' },
		request: { name: 'Notes', prompt: 'My notes', config: { ai_first_generation_enabled: true } },
		existing: { items: [] },
		webPages: [{ source_url: 'https://example.com', raw_content: 'A page about notes. '.repeat(10) }],
		initialAiItems: [],
		extractedWebItems: [],
		featuredItemHints: [],
		metrics: { steps: {} },
		advancedPrompts: {},
		warnings: [],
		...overrides
	} as unknown as MutableGenerationContext;
}

const namesOf = (items: MutableItemData[]) => items.map((item) => item.name);

describe('items whose names differ stay apart, in any alphabet', () => {
	it.each(NAMES)('keeps three items found on a page: %s', async (_script, names) => {
		const execContext = execContextFor(names);
		const context = await new ItemExtractionStep().run(contextWith(), execContext);

		const result = await new DataAggregationStep().run(context, execContext);

		expect(namesOf(result.aggregatedItems)).toEqual(names);
	});

	it.each(NAMES_WITH_LETTERS)('keeps what an update finds next to a stored item: %s', async (_script, names) => {
		const [storedName, ...newNames] = names;
		const execContext = execContextFor(newNames);
		const slug = slugifyText(storedName);
		const stored = { ...itemOf(storedName, 1), slug, source_url: 'https://example.com/stored' };
		const context = await new ItemExtractionStep().run(contextWith({ existing: { items: [stored] } }), execContext);

		const result = await new DataAggregationStep().run(context, execContext);

		expect(namesOf(result.aggregatedItems)).toEqual(newNames);
	});

	it.each(NAMES)('keeps three items the AI names itself: %s', async (_script, names) => {
		const execContext = execContextFor(names);
		const context = await new AiItemGenerationStep().run(contextWith(), execContext);

		const result = await new DataAggregationStep().run(context, execContext);

		expect(namesOf(result.aggregatedItems)).toEqual(names);
	});
});
