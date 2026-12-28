import { generateText } from 'ai';
import { UserResearchService } from '../user-research.service';

jest.mock('ai', () => ({ generateText: jest.fn(), stepCountIs: jest.fn() }));
jest.mock('../provider-resolver', () => ({
    isTransientProviderError: () => false,
    resolveAiProvidersForResearch: async () => [{ providerName: 'demo', model: {} }],
    resolveSearchProviderIds: async () => [],
}));
jest.mock('../tools', () => ({
    createSearchWebTool: () => ({}),
    createFetchPageTool: () => ({}),
    createFinalizeTool: ({ onFinalize }: { onFinalize: (profile: unknown) => void }) => ({
        finish: onFinalize,
    }),
}));

const foundProfile = {
    expertise: ['Baking'],
    topics: ['bread'],
    confidence: 'high',
    sources: [],
};

/** The research finds a profile; the second answer is what the account says once it is done. */
function makeService(optOutWhenDone: boolean) {
    const account = { id: 'u1', username: 'Mara', email: 'mara@example.com' };
    const users = {
        findById: jest
            .fn()
            .mockResolvedValueOnce({ ...account, userResearchOptOut: false })
            .mockResolvedValueOnce({ ...account, userResearchOptOut: optOutWhenDone }),
        update: jest.fn(),
    };
    jest.mocked(generateText).mockImplementation((async (options: {
        tools: { finalize: { finish: (profile: unknown) => void } };
    }) => {
        options.tools.finalize.finish(foundProfile);
        return { steps: [], totalUsage: { totalTokens: 10 } };
    }) as unknown as typeof generateText);

    const service = new UserResearchService(
        users as never,
        { findProviderAccountsByUserId: async () => [] } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { tryIncrementRuns: async () => undefined } as never,
        {} as never,
    );
    return { service, users };
}

describe('UserResearchService while the person decides about research', () => {
    it('keeps nothing when research was turned off while it was running', async () => {
        const { service, users } = makeService(true);

        const result = await service.research('u1');

        expect(result.status).toBe('no-data');
        expect(result.profile).toBeUndefined();
        expect(users.update).not.toHaveBeenCalled();
    });

    it('saves what it found when research is still on', async () => {
        const { service, users } = makeService(false);

        const result = await service.research('u1');

        expect(result.status).toBe('completed');
        expect(users.update).toHaveBeenCalledWith(
            'u1',
            expect.objectContaining({
                inferredInterests: expect.objectContaining({ topics: ['bread'] }),
            }),
        );
    });
});
