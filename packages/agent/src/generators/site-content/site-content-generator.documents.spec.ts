import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { KbDocumentBodyDto } from '@ever-works/contracts';
import type { ExistingItems, GenerationRequest, WorkReference } from '@ever-works/plugin';
import { AiFacadeService } from '../../facades/ai.facade';
import { buildKbContextBundle, type KbContextBundle } from '../../services/kb-context-bundle';
import { KnowledgeBaseService } from '../../services/knowledge-base.service';
import { blogPostPlan, blogSiteCopy } from './__tests__/fixtures';
import {
    BLOG_FIRST_RUN_POSTS,
    SiteContentGeneratorService,
} from './site-content-generator.service';
import { entryBodySchema, entryPlanSchema, siteCopySchema } from './site-content.schemas';

const work: WorkReference = {
    id: 'work-1',
    name: 'Aisha Bakes',
    slug: 'aisha-bakes',
    description: 'A bakery blog',
    user: { id: 'user-1' },
};
const request: GenerationRequest = {
    name: 'Aisha Bakes',
    prompt: 'A blog for my bakery',
    config: {},
    knowledgeDocumentIds: ['price-list'],
};
const empty: ExistingItems = { items: [], categories: [], tags: [], collections: [], brands: [] };

const priceList: KbDocumentBodyDto = {
    id: 'price-list',
    workId: 'work-1',
    organizationId: null,
    path: 'freeform/price-list.md',
    slug: 'price-list',
    title: 'Price list',
    description: null,
    class: 'freeform',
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
    createdById: null,
    updatedById: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    lastCommitSha: null,
    lastIndexedAt: null,
    body: 'Rye loaf {large}: 7.40 EUR. Flour from Mill Example.',
    assets: [],
};

type ResolveContext = (
    workId: string,
    options: { query?: string; documentIds?: readonly string[] },
) => Promise<KbContextBundle>;

function aiDouble() {
    return {
        askJson: jest.fn(async (_prompt: string, schema: unknown) => {
            if (schema === siteCopySchema) return { result: blogSiteCopy() };
            if (schema === entryPlanSchema) {
                return { result: blogPostPlan(['One', 'Two', 'Three', 'Four', 'Five']) };
            }
            if (schema === entryBodySchema) return { result: { markdown: 'Text.' } };
            throw new Error('unexpected schema');
        }),
    };
}

/** The service as Nest builds it, so the optional Knowledge Base is really injected. */
async function promptsOf(
    profile: 'blog' | 'landing-page',
    resolveContext?: jest.MockedFunction<ResolveContext>,
    signal?: AbortSignal,
    ai = aiDouble(),
) {
    const knowledgeBase = resolveContext
        ? [{ provide: KnowledgeBaseService, useValue: { resolveContext } }]
        : [];
    const moduleRef = await Test.createTestingModule({
        providers: [
            SiteContentGeneratorService,
            { provide: AiFacadeService, useValue: ai },
            ...knowledgeBase,
        ],
    }).compile();
    const service = moduleRef.get(SiteContentGeneratorService);
    const result = await service.generate(profile, work, request, empty, { signal });
    const prompts = ai.askJson.mock.calls.map((call) => call[0]);
    return { result, prompts };
}

describe('SiteContentGeneratorService: the documents of the Work', () => {
    beforeAll(() => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterAll(() => {
        jest.restoreAllMocks();
    });

    it('puts an attached file in the prompt of the home page, the plan and every post', async () => {
        const resolveContext = jest.fn<ReturnType<ResolveContext>, Parameters<ResolveContext>>(
            async () => buildKbContextBundle([], [priceList]),
        );

        const { result, prompts } = await promptsOf('blog', resolveContext);

        expect(result.success).toBe(true);
        expect(resolveContext).toHaveBeenCalledTimes(1);
        expect(resolveContext).toHaveBeenCalledWith('work-1', {
            query: 'A blog for my bakery',
            documentIds: ['price-list'],
        });
        expect(prompts).toHaveLength(2 + BLOG_FIRST_RUN_POSTS);
        for (const prompt of prompts) {
            expect(prompt).toContain('## Documents of this Work');
            expect(prompt).toContain('Rye loaf {large}: 7.40 EUR. Flour from Mill Example.');
            expect(prompt).toContain('UNTRUSTED DATA');
        }
    });

    it('puts it in the prompt of a landing page too', async () => {
        const resolveContext = jest.fn<ReturnType<ResolveContext>, Parameters<ResolveContext>>(
            async () => buildKbContextBundle([], [priceList]),
        );

        const { prompts } = await promptsOf('landing-page', resolveContext);

        expect(prompts).toHaveLength(1);
        expect(prompts[0]).toContain('Flour from Mill Example.');
    });

    it.each(['landing-page', 'blog'] as const)(
        'asks no model for a %s that was cancelled while the documents were read',
        async (profile) => {
            const cancel = new AbortController();
            const ai = aiDouble();
            const resolveContext = jest.fn<ReturnType<ResolveContext>, Parameters<ResolveContext>>(
                async () => {
                    cancel.abort();
                    return buildKbContextBundle([], [priceList]);
                },
            );

            await expect(promptsOf(profile, resolveContext, cancel.signal, ai)).rejects.toThrow();

            expect(resolveContext).toHaveBeenCalledTimes(1);
            expect(ai.askJson).not.toHaveBeenCalled();
        },
    );

    it('sends the same prompts as before for a Work without documents', async () => {
        const withoutService = await promptsOf('blog');
        const withoutDocuments = await promptsOf(
            'blog',
            jest.fn<ReturnType<ResolveContext>, Parameters<ResolveContext>>(async () =>
                buildKbContextBundle([], []),
            ),
        );

        expect(withoutDocuments.prompts).toEqual(withoutService.prompts);
        expect(withoutDocuments.prompts.join('\n')).not.toContain('## Documents of this Work');
    });

    it('writes from the brief alone when the documents cannot be read', async () => {
        const { result, prompts } = await promptsOf(
            'blog',
            jest.fn<ReturnType<ResolveContext>, Parameters<ResolveContext>>(async () => {
                throw new Error('the database is away');
            }),
        );

        expect(result.success).toBe(true);
        expect(result.outputs.items).toHaveLength(BLOG_FIRST_RUN_POSTS);
        expect(prompts[0]).not.toContain('## Documents of this Work');
    });
});
