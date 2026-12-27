import { Logger } from '@nestjs/common';
import { substituteVariables } from '@ever-works/plugin';
import type {
    AskJsonOptions,
    ExistingItems,
    GenerationRequest,
    PipelineResult,
    WorkReference,
} from '@ever-works/plugin';
import type { KbContextBundleData, KbDocumentBodyDto } from '@ever-works/contracts';

import { StepPipelineExecutorService } from '../step-pipeline-executor.service';
import { PipelineBuilderService } from '../pipeline-builder.service';
import { PipelineFacadeService } from '../pipeline-facade.service';
import { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import { StandardPipelinePlugin } from '../../../../plugins/standard-pipeline/src/standard-pipeline.plugin';

// The source validation step asks each page whether it is there. No test may go to the internet.
jest.mock('@ever-works/plugin/helpers/ssrf-guard', () => ({
    ...jest.requireActual('@ever-works/plugin/helpers/ssrf-guard'),
    safeFetchWithDnsPin: jest.fn().mockResolvedValue({ status: 200, ok: true, headers: new Map() }),
}));

for (const level of ['error', 'warn', 'log', 'debug'] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
}

/**
 * One whole run of the standard pipeline, from the executor to the finished items, with the real steps and stand-ins
 * for the AI, the web search and the page reader. It shows which calls get the text of the Work's documents.
 */

const WORK: WorkReference = {
    id: 'work-cafes',
    name: 'My places',
    slug: 'my-places',
    user: { id: 'user-marie' },
};
const PROMPT = 'Make a directory from my file';
const EXISTING: ExistingItems = { items: [], categories: [], tags: [] };
const BRIEF = 'Vegan cafés in Lisbon, no chains.';
const LINKED = 'https://cafe-anna.example.com';
const DOCUMENT = [
    'Vegan cafés in Lisbon. Leave out the chains.',
    `- Café Anna: dogs welcome, ${LINKED}`,
    '- Bar Dois: closed on Mondays, {topicName}',
].join('\n');

/** Beginnings of the sentences this change adds to a prompt. */
const DOCUMENT_TRACES = [
    'Leave out the chains',
    'Documents of this Work',
    'Background from the doc',
];

interface SentCall {
    taskId: string;
    prompt: string;
    schema: unknown;
}

function bundleOf(body: string): KbContextBundleData {
    const document = { id: 'doc-1', slug: 'cafes', title: 'Cafés', class: 'freeform', body };
    return { alwaysInjected: [], queryRetrieved: [document as unknown as KbDocumentBodyDto] };
}

function item(name: string, more: Record<string, unknown> = {}) {
    const empty = { source_url: null, featured: false, brand: null, brand_logo_url: null };
    return { name, description: `About ${name}`, images: [], ...empty, ...more };
}

/** Reads the list of the document the way a model would: from the prompt, and from nothing else. */
function itemsListedIn(prompt: string) {
    const lines = prompt
        .split('\n')
        .filter((line) => line.startsWith('- Café Anna') || line.startsWith('- Bar'));
    return lines.map((line) => {
        const [name, description] = line.slice(2).split(': ');
        const link = description.match(/https:\/\/\S+/)?.[0] ?? null;
        return item(name, { description, source_url: link });
    });
}

function itemsBlockOf(prompt: string): Array<Record<string, unknown>> {
    const start = prompt.lastIndexOf('<items>\n') + '<items>\n'.length;
    return JSON.parse(prompt.slice(start, prompt.indexOf('\n</items>', start)));
}

const ANSWERS: Record<string, (prompt: string) => unknown> = {
    'prompt-processing': (prompt) => ({
        extractedUrls: [LINKED],
        suggestedCategories: [],
        priorityCategories: [],
        featuredItemHints: [],
        subject: 'cafés',
        rewrittenPrompt: PROMPT,
        ...(prompt.includes('Leave out the chains') ? { documentBrief: BRIEF } : {}),
    }),
    'domain-detection': () => ({ domain_type: 'services', confidence: 0.9 }),
    'ai-item-generation-assessment': () => ({
        can_proceed: true,
        reason_if_cannot_proceed: null,
        suggested_clarifications: null,
    }),
    'ai-item-generation': () => ({ items: [item('Café Central')] }),
    'search-query-generation': () => ({ queries: ['cafés one', 'cafés two', 'cafés three'] }),
    'content-filtering': () => ({
        relevant: true,
        relevance_score: 0.9,
        reason: 'It is about cafés',
    }),
    'item-extraction': (prompt) => {
        const page = prompt.match(/Page of (\S+)/)[1];
        return { items: [item(`Place of ${page}`, { source_url: page })] };
    },
    'item-extraction-documents': (prompt) => ({ items: itemsListedIn(prompt) }),
    'ai-deduplication': (prompt) => ({
        items: itemsBlockOf(prompt).map((one) => item(one.name as string, one)),
    }),
    'category-processing': (prompt) => ({
        items: itemsBlockOf(prompt).map((one) => ({
            ...item(one.name as string, one),
            category: 'Cafés',
            tags: ['vegan'],
        })),
    }),
    'source-validation': () => ({
        is_official: true,
        is_relevant: true,
        confidence_score: 0.9,
        url_type: 'official_website',
        reasoning: 'Its own page',
    }),
    'markdown-generation': () => ({ markdown: 'A place.' }),
};

interface RunOptions {
    documents?: string;
    config?: Record<string, unknown>;
    getPrompt?: (key: string, defaultPrompt: string) => Promise<string>;
}

async function run(
    options: RunOptions = {},
): Promise<{ calls: SentCall[]; result: PipelineResult }> {
    const calls: SentCall[] = [];
    const askJson = async (
        template: string,
        schema: unknown,
        askOptions: AskJsonOptions<string>,
    ) => {
        const taskId = askOptions.routing.taskId;
        const prompt = substituteVariables(template, askOptions.variables);
        calls.push({ taskId, prompt, schema });
        return { result: ANSWERS[taskId](prompt), usage: null, cost: null };
    };
    const search = async (query: string) => [
        {
            url: `https://pages.example.com/${encodeURIComponent(query)}`,
            title: query,
            content: '',
        },
    ];
    const extractContent = async (url: string) => ({ rawContent: `Page of ${url} `.repeat(20) });
    const getPrompt =
        options.getPrompt ?? (async (_key: string, defaultPrompt: string) => defaultPrompt);

    const facades = new PipelineFacadeService(
        { askJson, isConfigured: () => true } as never,
        { search, isConfigured: () => true, getActiveProviderName: async () => null } as never,
        { isAvailable: () => false, isConfigured: () => false } as never,
        { extractContent, isConfigured: () => true } as never,
        { getPrompt, isConfigured: () => true } as never,
    );
    const events = { emit: jest.fn(), on: jest.fn(), off: jest.fn() };
    const registry = new PluginRegistryService(events as never);
    const settings = { getSettings: jest.fn().mockResolvedValue({}) };
    const plugin = new StandardPipelinePlugin();
    await plugin.onLoad({ logger: new Logger() } as never);
    registry.register(plugin as never, plugin.getManifest() as never);
    registry.updateState(plugin.id, 'loaded');

    const bundle = bundleOf(options.documents ?? '');
    const knowledge = {
        alwaysInjected: [],
        queryRetrieved: options.documents ? bundle.queryRetrieved : [],
    };
    const executor = new StepPipelineExecutorService(
        new PipelineBuilderService(registry, settings as never),
        registry,
        events as never,
        facades,
        { addLogInterceptor: () => () => undefined } as never,
        undefined,
        { resolveContext: async () => knowledge } as never,
    );

    const request: GenerationRequest = {
        name: WORK.name,
        prompt: PROMPT,
        config: { ...plugin.getDefaultValues(), ...options.config },
    };
    const result = await executor.execute(plugin as never, WORK, request, EXISTING);
    return { calls, result };
}

function tasksThatGot(calls: SentCall[], text: string): string[] {
    return calls.filter((call) => call.prompt.includes(text)).map((call) => call.taskId);
}

function namesOf(result: PipelineResult): string[] {
    return result.outputs.items.map((one) => one.name).sort();
}

describe('A run of the standard pipeline reads the documents of its Work', () => {
    it('sends the documents in three calls of a default run, however many pages it reads', async () => {
        const { calls } = await run({ documents: DOCUMENT });

        const pageCalls = calls.filter((call) => call.taskId === 'item-extraction');
        expect(pageCalls.length).toBeGreaterThan(1);
        expect(tasksThatGot(calls, DOCUMENT)).toEqual([
            'prompt-processing',
            'search-query-generation',
            'item-extraction-documents',
        ]);
    });

    it('sends them in both calls of AI-first generation when that is switched on', async () => {
        const { calls } = await run({
            documents: DOCUMENT,
            config: { ai_first_generation_enabled: true },
        });

        expect(tasksThatGot(calls, DOCUMENT)).toEqual([
            'prompt-processing',
            'ai-item-generation-assessment',
            'ai-item-generation',
            'search-query-generation',
            'item-extraction-documents',
        ]);
    });

    it('tells the calls about single pages and groups of items in one sentence what the documents add', async () => {
        const { calls } = await run({ documents: DOCUMENT });

        const informed = new Set(tasksThatGot(calls, BRIEF));
        expect([...informed].sort()).toEqual([
            'ai-deduplication',
            'category-processing',
            'content-filtering',
            'domain-detection',
            'item-extraction',
            'item-extraction-documents',
            'search-query-generation',
        ]);
    });

    it('puts the items listed in the document in the Work, with and without a link', async () => {
        const { result } = await run({ documents: DOCUMENT });

        const items = result.outputs.items;
        const anna = items.find((one) => one.name === 'Café Anna');
        const dois = items.find((one) => one.name === 'Bar Dois');
        expect(anna).toMatchObject({ source_url: LINKED });
        expect(anna.description).toContain('dogs welcome');
        expect(dois.description).toContain('closed on Mondays');
        // The web search finds the page of an item that has none.
        expect(dois.source_url).toContain('https://pages.example.com/');
        expect(items.length).toBe(5);
    });

    it('keeps the block fenced and as it was built, with an externally managed prompt too', async () => {
        const getPrompt = async (key: string, defaultPrompt: string) => `${key}\n${defaultPrompt}`;
        const { calls } = await run({ documents: DOCUMENT, getPrompt });

        const withDocuments = calls.filter((call) => call.prompt.includes(DOCUMENT));
        expect(withDocuments).toHaveLength(3);
        for (const { prompt } of withDocuments) {
            expect(prompt.startsWith('standard-pipeline.')).toBe(true);
            expect(prompt).toMatch(/UNTRUSTED DATA from this Work's knowledge base[^\n]+\n<kb>\n/);
            expect(prompt.endsWith('</kb>')).toBe(true);
        }
    });

    it('sends the prompts of a run without documents unchanged, and no other call', async () => {
        const config = { ai_first_generation_enabled: true };
        const without = await run({ config });
        const withDocuments = await run({ documents: DOCUMENT, config });

        for (const trace of DOCUMENT_TRACES) {
            expect(tasksThatGot(without.calls, trace)).toEqual([]);
            expect(tasksThatGot(withDocuments.calls, trace)).not.toEqual([]);
        }
        expect(without.calls.map((call) => call.taskId)).not.toContain('item-extraction-documents');

        const [plain] = without.calls;
        const [extended] = withDocuments.calls;
        expect(plain.taskId).toBe('prompt-processing');
        expect(extended.prompt.startsWith(`${plain.prompt}\n\n`)).toBe(true);
        expect(Object.keys((plain.schema as { shape: object }).shape)).not.toContain(
            'documentBrief',
        );
        expect(namesOf(without.result)).not.toContain('Bar Dois');
    });
});
