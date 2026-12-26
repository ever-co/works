import type { SearchFacadeService } from '../../../facades/search.facade';
import type { UserResearchLimitsService } from '../../limits';
import { createSearchWebTool } from '../search-web.tool';

const TAVILY_RESULTS = [
    { title: 'Seed swap this Sunday', url: 'https://garden.example.com/swap', score: 1 },
];

function searchToolWith(search: jest.Mock) {
    const searchWeb = createSearchWebTool({
        searchFacade: { search } as unknown as SearchFacadeService,
        limits: {} as unknown as UserResearchLimitsService,
        userId: 'user-rosa',
        providerChain: ['valyu', 'tavily'],
        logger: { warn: jest.fn() } as never,
    });
    const execute = searchWeb.execute;
    if (!execute) {
        throw new Error('the searchWeb tool has no execute');
    }
    return (query: string) => execute({ query }, { toolCallId: 'call-1', messages: [] });
}

describe('searchWeb tool', () => {
    it('moves on to the next provider when Valyu is busy', async () => {
        const search = jest
            .fn()
            .mockRejectedValueOnce(new Error('Rate limit exceeded'))
            .mockResolvedValueOnce(TAVILY_RESULTS);

        const answer = await searchToolWith(search)('garden club seed swap');

        expect(answer).toEqual({
            results: [
                {
                    title: 'Seed swap this Sunday',
                    url: 'https://garden.example.com/swap',
                    publishedDate: undefined,
                },
            ],
        });
        expect(search.mock.calls.map((call) => call[2].providerOverride)).toEqual([
            'valyu',
            'tavily',
        ]);
    });

    it("hands Valyu's reason back without stopping the run when Valyu refuses the key", async () => {
        const search = jest.fn().mockRejectedValueOnce(new Error('Invalid API key'));

        const answer = await searchToolWith(search)('garden club seed swap');

        expect(answer).toEqual({ results: [], error: 'Invalid API key' });
    });
});
