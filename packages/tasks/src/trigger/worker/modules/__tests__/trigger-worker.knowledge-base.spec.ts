import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import superjson from 'superjson';
import {
    FullPipelineExecutorService,
    StepPipelineExecutorService,
} from '@ever-works/agent/pipeline';
import { createEmptyPipelineOutputs } from '@ever-works/plugin';
import type {
    ExistingItems,
    GenerationRequest,
    IPipelinePlugin,
    PipelineExecutionOptions,
    PipelineResult,
    StepExecutionContext,
    WorkReference,
} from '@ever-works/plugin';
import type { KbDocumentBodyDto } from '@ever-works/contracts';
import { TriggerWorkerModule } from '../trigger-worker.module';

/**
 * A generation usually runs in this worker, which owns no database. Both pipeline executors take
 * the Knowledge Base service `@Optional()`, so a container without it boots and generates without
 * the Work's documents. Only the real container proves the service is there, so the module the
 * generation task boots is booted here, against a stub of the API's internal endpoint.
 */

const WORK: WorkReference = {
    id: 'work-coffee',
    name: 'Coffee roasters',
    slug: 'coffee-roasters',
    user: { id: 'user-marie' },
};

const REQUEST: GenerationRequest = {
    name: 'Coffee roasters',
    prompt: 'List the coffee roasters of Lyon',
    config: {},
    knowledgeDocumentIds: ['doc-menu', 'doc-of-another-work'],
};

const EXISTING: ExistingItems = { items: [], categories: [], tags: [] };

const BRAND_TEXT = 'Always write the name as Café Lumière.';
const MENU_TEXT = 'The espresso costs 2.40 euros.';
const FOREIGN_TEXT = 'The secret recipe of another Work.';

function documentOf(
    fields: Pick<KbDocumentBodyDto, 'id' | 'workId' | 'class' | 'title' | 'body'>,
): KbDocumentBodyDto {
    return {
        organizationId: null,
        path: `${fields.class}/${fields.id}.md`,
        slug: fields.id,
        description: null,
        tags: [],
        categories: [],
        status: 'active',
        locked: false,
        lockMode: null,
        language: 'en',
        wordCount: null,
        tokenCount: null,
        source: 'user',
        sourceUploadId: null,
        sourceUrl: null,
        generatedByAgentRunId: null,
        createdById: 'user-marie',
        updatedById: null,
        createdAt: '2026-12-01T09:00:00.000Z',
        updatedAt: '2026-12-01T09:00:00.000Z',
        lastCommitSha: null,
        lastIndexedAt: null,
        assets: [],
        ...fields,
    } as KbDocumentBodyDto;
}

const BRAND = documentOf({
    id: 'doc-brand',
    workId: WORK.id,
    class: 'brand',
    title: 'Brand',
    body: BRAND_TEXT,
});
const MENU = documentOf({
    id: 'doc-menu',
    workId: WORK.id,
    class: 'research',
    title: 'Menu',
    body: MENU_TEXT,
});
const FOREIGN = documentOf({
    id: 'doc-of-another-work',
    workId: 'work-tea',
    class: 'research',
    title: 'Recipe',
    body: FOREIGN_TEXT,
});

interface RemoteCall {
    name: string;
    method: string;
    args: unknown[];
}

interface ContextOptions {
    query?: string;
    documentIds?: string[];
}

/** What the API's `resolveContext` answers: the documents of the Work named, and of no other. */
function knowledgeOf(workId: string, options: ContextOptions) {
    const named = (options.documentIds ?? [])
        .map((id) => [MENU, FOREIGN].find((document) => document.id === id))
        .filter((document) => document?.workId === workId);
    const alwaysInjected = [BRAND].filter((document) => document.workId === workId);
    return { alwaysInjected, decisions: [], queryRetrieved: named };
}

async function readBody(request: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
}

describe('TriggerWorkerModule: the Knowledge Base of a generation', () => {
    let api: Server;
    let context: INestApplicationContext;
    let apiKnowsTheKnowledgeBase: boolean;
    let knowledgeCalls: RemoteCall[];
    let warnings: string[];
    const savedUrl = process.env.TRIGGER_INTERNAL_API_URL;
    const savedSecret = process.env.TRIGGER_INTERNAL_SECRET;

    beforeAll(async () => {
        apiKnowsTheKnowledgeBase = true;
        knowledgeCalls = [];
        warnings = [];

        api = createServer(async (request, response) => {
            const body = JSON.parse((await readBody(request)) || '{}');
            const isKnowledgeCall = body.name === 'KnowledgeBaseService';
            response.setHeader('content-type', 'application/json');

            if (isKnowledgeCall && apiKnowsTheKnowledgeBase) {
                const args = superjson.deserialize(body.args) as [string, ContextOptions];
                knowledgeCalls.push({ name: body.name, method: body.method, args });
                const answer = knowledgeOf(args[0], args[1]);
                response.end(JSON.stringify({ result: superjson.serialize(answer) }));
                return;
            }
            if (body.name === 'CacheManager') {
                response.end(JSON.stringify({ result: superjson.serialize(null) }));
                return;
            }
            response.statusCode = 400;
            response.end(
                JSON.stringify({
                    message: `Unknown remote target: ${body.name}`,
                    error: 'Bad Request',
                    statusCode: 400,
                }),
            );
        });
        await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', () => resolve()));
        const { port } = api.address() as AddressInfo;
        process.env.TRIGGER_INTERNAL_API_URL = `http://127.0.0.1:${port}`;
        process.env.TRIGGER_INTERNAL_SECRET = 'worker-knowledge-base-spec-secret';

        context = await NestFactory.createApplicationContext(TriggerWorkerModule, {
            abortOnError: false,
            logger: {
                log: () => undefined,
                error: () => undefined,
                warn: (message: unknown) => warnings.push(String(message)),
            },
        });
    }, 180_000);

    afterAll(async () => {
        await context?.close();
        await new Promise<void>((resolve) => api.close(() => resolve()));
        if (savedUrl === undefined) delete process.env.TRIGGER_INTERNAL_API_URL;
        else process.env.TRIGGER_INTERNAL_API_URL = savedUrl;
        if (savedSecret === undefined) delete process.env.TRIGGER_INTERNAL_SECRET;
        else process.env.TRIGGER_INTERNAL_SECRET = savedSecret;
    });

    beforeEach(() => {
        apiKnowsTheKnowledgeBase = true;
        knowledgeCalls.length = 0;
        warnings.length = 0;
    });

    /** Runs a pipeline that owns its execution and answers the context it was given. */
    async function runSelfManaged(): Promise<{
        result: PipelineResult;
        seen: StepExecutionContext | undefined;
    }> {
        let seen: StepExecutionContext | undefined;
        const plugin = {
            id: 'self-managed',
            getStepDefinitions: () => [],
            execute: async (
                _work: WorkReference,
                _request: GenerationRequest,
                _existing: ExistingItems,
                options?: PipelineExecutionOptions,
            ) => {
                seen = options?.execContext;
                return {
                    success: true,
                    outputs: createEmptyPipelineOutputs(),
                    duration: 0,
                    stepsCompleted: 1,
                    totalSteps: 1,
                };
            },
        } as unknown as IPipelinePlugin;

        const executor = context.get(FullPipelineExecutorService, { strict: false });
        const result = await executor.execute(plugin, WORK, REQUEST, EXISTING);
        return { result, seen };
    }

    /** Runs a one-step pipeline the engine drives and answers the context its step was given. */
    async function runStepBased(): Promise<{
        result: PipelineResult;
        seen: StepExecutionContext | undefined;
    }> {
        let seen: StepExecutionContext | undefined;
        const step = {
            id: 'write',
            name: 'Write',
            description: 'Writes the items',
            position: { type: 'first' },
            dependencies: [],
            provides: [],
            requires: [],
            optional: false,
            parallelizable: false,
            estimatedDuration: 1,
        };
        const plugin = {
            id: 'step-based',
            getStepDefinitions: () => [step],
            isValidStepId: (id: string) => id === step.id,
            createContext: (
                work: WorkReference,
                request: GenerationRequest,
                existing: ExistingItems,
            ) => ({ work, request, existing, warnings: [] }),
            contextToSnapshot: () => ({}),
            contextFromSnapshot: () => ({}),
            canSkipStep: () => false,
            executeStep: async (
                _stepId: string,
                stepContext: unknown,
                execContext: StepExecutionContext,
            ) => {
                seen = execContext;
                return stepContext;
            },
            extractResult: (_context: unknown, meta: Partial<PipelineResult>) => ({
                success: true,
                outputs: createEmptyPipelineOutputs(),
                ...meta,
            }),
        } as unknown as IPipelinePlugin;

        const executor = context.get(StepPipelineExecutorService, { strict: false });
        const result = await executor.execute(plugin, WORK, REQUEST, EXISTING);
        return { result, seen };
    }

    const EXECUTORS = [
        ['a pipeline that owns its execution', runSelfManaged],
        ['a pipeline the engine runs step by step', runStepBased],
    ] as const;

    it.each(EXECUTORS)(
        'gives %s the text of the Work and of the documents named',
        async (_, run) => {
            const { result, seen } = await run();

            expect(result.success).toBe(true);
            expect(seen?.kbPrompt).toContain(BRAND_TEXT);
            expect(seen?.kbPrompt).toContain(MENU_TEXT);
            expect(seen?.kbPrompt).not.toContain(FOREIGN_TEXT);
            expect(knowledgeCalls).toEqual([
                {
                    name: 'KnowledgeBaseService',
                    method: 'resolveContext',
                    args: [
                        WORK.id,
                        { query: REQUEST.prompt, documentIds: REQUEST.knowledgeDocumentIds },
                    ],
                },
            ]);
        },
    );

    it.each(EXECUTORS)(
        'finishes %s without the text, with one warning, beside an older API',
        async (_, run) => {
            apiKnowsTheKnowledgeBase = false;

            const { result, seen } = await run();

            expect(result.success).toBe(true);
            expect(seen).toBeDefined();
            expect(seen?.kbPrompt).toBeUndefined();
            const aboutKnowledge = warnings.filter((line) => line.includes('KnowledgeBaseService'));
            expect(aboutKnowledge).toHaveLength(1);
            expect(aboutKnowledge[0]).toContain(WORK.id);
        },
    );
});
