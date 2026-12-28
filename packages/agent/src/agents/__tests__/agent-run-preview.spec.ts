import type { AgentAiDispatchFacade } from '../agent-ai-dispatch-facade';
import { AgentPromptPreviewService } from '../agent-prompt-preview.service';
import { AgentRunService } from '../agent-run.service';
import { PromptAssemblerService } from '../prompt-assembler.service';

const SECRET = `sk-ant-api03-${'a1B2c3D4'.repeat(11)}`;

const agent = {
    id: 'agent-1',
    userId: 'sara',
    workId: 'work-1',
    organizationId: null,
    tenantId: null,
    name: 'Newsletter',
    slug: 'newsletter',
    soulMd: 'You write a friendly newsletter.',
    agentsMd: `Post with the key ${SECRET}.`,
    heartbeatMd: 'Look for news of the week.',
    permissions: { canCreateTasks: true },
    aiProviderId: 'openrouter',
    modelId: 'some/model',
    maxSkillContextTokens: 1000,
    memoryRecallEnabled: true,
};

const skillRow = (slug: string, priority: number, length: number, allowedTools?: string[]) => ({
    binding: { priority },
    skill: {
        id: `skill-${slug}`,
        slug,
        instructionsMd: slug.padEnd(length, '.'),
        frontmatter: allowedTools ? { allowedTools } : null,
    },
});

const SKILLS = [
    skillRow('tone-of-voice', 1, 400),
    skillRow('long-manual', 2, 8000),
    skillRow('send-mail', 3, 400, ['sendEmail']),
];

const ONLY_READING_TOOLS = {
    matrix: { allow: ['getSkillBody'], deny: [] },
    chain: [],
};

function setUp() {
    const written = {
        runs: jest.fn().mockResolvedValue(undefined),
        logs: jest.fn().mockResolvedValue(undefined),
        activity: jest.fn().mockResolvedValue(undefined),
        factUse: jest.fn().mockResolvedValue(undefined),
        readiness: jest.fn(),
    };
    const dispatch = jest.fn().mockResolvedValue({
        text: 'Done.',
        toolCalls: [],
        finishReason: 'stop',
        model: 'some/model',
    });
    const resolveGrantedTools = jest.fn().mockResolvedValue({
        tools: [
            { name: 'getSkillBody', description: 'Reads a Skill.', parameters: {} },
            { name: 'submitTaskReview', description: 'For reviews only.', parameters: {} },
        ],
        refused: [{ toolName: 'sendEmail', source: 'agent' }],
    });
    const runs = {
        findByAgent: jest.fn().mockResolvedValue([]),
        findById: jest.fn().mockResolvedValue({ status: 'running', triggerKind: 'manual' }),
        takeSteeringSignals: jest
            .fn()
            .mockResolvedValue({ pendingInput: [], interruptRequested: false }),
        createQueued: written.runs,
        markFailed: written.runs,
        markCompleted: written.runs,
        setMemorySessionId: written.runs,
        addTokens: written.runs,
    };
    const service = new AgentRunService(
        { findById: jest.fn().mockResolvedValue(agent) } as never,
        runs as never,
        { append: written.logs } as never,
        { findByAgentId: jest.fn().mockResolvedValue(null) } as never,
        new PromptAssemblerService(),
        { resolveActive: jest.fn().mockResolvedValue(SKILLS) } as never,
        { log: written.activity, logOnce: written.activity } as never,
        undefined,
        undefined,
        { resolveGrantedTools } as never,
        { dispatch } as unknown as AgentAiDispatchFacade,
    );
    const recall = jest.fn().mockResolvedValue({
        status: 'injected',
        block: '# MEMORY FACTS\n- Berlin office',
        factIds: ['fact-1'],
        pinnedCount: 1,
        matchedCount: 0,
        leftOutCount: 0,
        approxTokens: 8,
        matching: 'later',
    });
    Object.assign(service, {
        logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
        visionContext: { resolveForUser: jest.fn().mockResolvedValue('Local news for everyone.') },
        memoryFacts: { recall, countUse: written.factUse },
        toolGrants: { resolve: jest.fn().mockResolvedValue(ONLY_READING_TOOLS) },
        skillRepo: { findByIdAndUser: written.readiness, recordReadiness: written.readiness },
    });
    const ai = {
        createChatCompletion: jest.fn(),
        describeChatModel: jest.fn().mockResolvedValue({
            providerId: 'openrouter',
            providerName: 'OpenRouter',
            modelId: 'some/model',
        }),
        resolveModelMetadata: jest.fn().mockResolvedValue({ inputCostPer1k: 0.002 }),
    };
    const previews = new AgentPromptPreviewService(service, ai as never);
    return { service, previews, ai, dispatch, written, recall, resolveGrantedTools };
}

describe('What "Run now" would send, without a run', () => {
    it('is the text of a real run', async () => {
        const { service, dispatch } = setUp();
        const preview = await service.previewRunNow('agent-1', 'sara');

        await service.execute({
            runId: 'run-1',
            agentId: 'agent-1',
            userId: 'sara',
            kind: 'heartbeat',
        });

        const sent = dispatch.mock.calls[0][0];
        expect(sent.messages).toEqual([
            { role: 'system', content: preview?.prompt.systemMessage },
            { role: 'user', content: preview?.prompt.userMessage },
        ]);
        expect(sent.tools).toEqual(preview?.tools);
    });

    it('calls no model and writes nothing', async () => {
        const { previews, ai, dispatch, written, recall, resolveGrantedTools } = setUp();

        await previews.preview('agent-1', 'sara');
        await new Promise(setImmediate);

        expect(dispatch).not.toHaveBeenCalled();
        expect(ai.createChatCompletion).not.toHaveBeenCalled();
        for (const write of Object.values(written)) expect(write).not.toHaveBeenCalled();
        expect(recall).toHaveBeenCalledWith(expect.objectContaining({ pinnedOnly: true }));
        expect(resolveGrantedTools.mock.calls[0][1]).toMatchObject({ withoutToolServers: true });
    });

    it('names each part, each Skill with its fate, the model and the cost of the input', async () => {
        const { previews } = setUp();

        const preview = await previews.preview('agent-1', 'sara');

        expect(preview?.parts.map((part) => part.name)).toEqual([
            'identity',
            'role',
            'operating-loop',
            'tools',
            'skills',
            'company-vision',
            'memory-facts',
        ]);
        expect(preview?.skills).toEqual([
            { slug: 'tone-of-voice', status: 'included', tokens: 100 },
            { slug: 'long-manual', status: 'no-room', tokens: 2000 },
            { slug: 'send-mail', status: 'no-tools', tokens: 100 },
        ]);
        expect(preview).toMatchObject({
            provider: { id: 'openrouter', name: 'OpenRouter' },
            modelId: 'some/model',
            tools: ['getSkillBody'],
            factsAreChosenLater: true,
            cutFromStart: null,
        });
        const total = preview?.totalTokens ?? 0;
        expect(preview?.toolTokens).toBeGreaterThan(0);
        expect(preview?.inputCostUsd).toBeCloseTo((total * 0.002) / 1000, 10);
    });

    it('shows no secret', async () => {
        const { previews } = setUp();

        const preview = await previews.preview('agent-1', 'sara');

        expect(preview?.systemMessage).toContain('Post with the key');
        expect(preview?.systemMessage).not.toContain(SECRET);
    });

    it.each([0, undefined])('knows no cost for a price of %s', async (inputCostPer1k) => {
        const { previews, ai } = setUp();
        ai.resolveModelMetadata.mockResolvedValue({ inputCostPer1k });

        const preview = await previews.preview('agent-1', 'sara');

        expect(preview?.inputCostUsd).toBeNull();
    });

    it('is there without an AI provider too', async () => {
        const { previews, ai } = setUp();
        ai.describeChatModel.mockRejectedValue(new Error('No provider'));

        const preview = await previews.preview('agent-1', 'sara');

        expect(preview).toMatchObject({ provider: null, modelId: null, inputCostUsd: null });
        expect(preview?.systemMessage).toContain('friendly newsletter');
    });

    it('is refused for the Agent of somebody else', async () => {
        const { previews } = setUp();

        await expect(previews.preview('agent-1', 'marie')).resolves.toBeNull();
    });

    it('says when the whole text lost its beginning', async () => {
        const { service, previews } = setUp();
        const long = { ...agent, soulMd: 'x'.repeat(60_000) };
        Object.assign(service, { agents: { findById: jest.fn().mockResolvedValue(long) } });

        const preview = await previews.preview('agent-1', 'sara');

        expect(preview?.cutFromStart).toMatchObject({ maxTokens: 12_000 });
        expect(preview?.parts[0]).toMatchObject({ name: 'identity', originalTokens: null });
    });
});
