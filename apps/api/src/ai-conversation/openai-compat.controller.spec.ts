jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/facades', () => ({}));
// EW-641 Phase 2/c row 34c — `OpenAiCompatService` now imports the
// agent/services barrel for KB mention injection. Stub it here to
// keep the controller spec free of agent transitive deps.
jest.mock('@ever-works/agent/services', () => ({
    KbMentionResolverService: class {},
    parseKbMentions: jest.fn().mockReturnValue([]),
    formatKbContext: jest.fn().mockReturnValue('<kb>\n</kb>'),
}));

import {
    DemoError,
    DemoModelNotAllowedError,
    DemoModelUnavailableError,
    DemoQuotaExceededError,
    DemoRateLimitedError,
} from '@ever-works/agent/demo';
import { BudgetExceededException } from '@ever-works/agent/budgets';
import { OpenAiCompatController } from './openai-compat.controller';
import { OpenAiCompatService } from './openai-compat.service';
import type { AuthenticatedUser } from '../auth/types/auth.types';

describe('OpenAiCompatController', () => {
    let controller: OpenAiCompatController;
    let service: jest.Mocked<
        Pick<
            OpenAiCompatService,
            'handleCompletion' | 'handleStreamingCompletion' | 'workBudgetReader'
        >
    >;
    let res: jest.Mocked<{
        setHeader: (name: string, value: string) => void;
        json: (body: unknown) => void;
        write: (chunk: string) => void;
        end: (payload?: string) => void;
        headersSent: boolean;
        destroyed: boolean;
        writableEnded: boolean;
        status: (code: number) => void;
        destroy: (error?: Error) => void;
    }>;
    const auth: AuthenticatedUser = { userId: 'user-1' } as AuthenticatedUser;

    beforeEach(() => {
        service = {
            handleCompletion: jest.fn(),
            handleStreamingCompletion: jest.fn().mockResolvedValue(undefined),
            workBudgetReader: jest.fn(),
        } as any;
        res = {
            setHeader: jest.fn(),
            json: jest.fn(),
            write: jest.fn(),
            end: jest.fn(),
            status: jest.fn(),
            destroy: jest.fn(),
            headersSent: false,
            destroyed: false,
            writableEnded: false,
        };
        controller = new OpenAiCompatController(service as unknown as OpenAiCompatService);
    });

    it('omits a marked provider error from the compatibility error body', async () => {
        const handling = 'urn:ever:conversation:display-only:v1';
        const content = 'temporary synthetic reply';
        service.handleCompletion.mockRejectedValue(Object.assign(new Error(content), { handling }));
        await controller.chatCompletions(
            auth,
            undefined,
            undefined,
            { messages: [] } as never,
            res,
        );
        expect(res.status).toHaveBeenCalledWith(422);
        expect(res.json).toHaveBeenCalledWith({
            error: {
                type: 'provider_unavailable',
                message: 'This reply can only be viewed in its original panel.',
            },
        });
        expect(JSON.stringify(res.json.mock.calls)).not.toContain(content);
    });

    it('closes an already-started marked stream without forwarding an error or writing a body', async () => {
        const cause = new Error('urn:ever:conversation:display-only:v1');
        const wrapped = new Error('temporary synthetic reply', { cause });
        service.handleStreamingCompletion.mockRejectedValue(wrapped);
        res.headersSent = true;
        await controller.chatCompletions(
            auth,
            undefined,
            undefined,
            { messages: [], stream: true } as never,
            res,
        );
        expect(res.destroy.mock.calls).toEqual([[]]);
        expect(res.write).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });

    it('streaming branch sets SSE headers and delegates to handleStreamingCompletion', async () => {
        const body = { stream: true, messages: [], model: 'auto' } as any;

        await controller.chatCompletions(auth, 'p-override', 'w-1', body, res);

        expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
        expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache');
        expect(res.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive');
        expect(res.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no');
        expect(service.handleStreamingCompletion).toHaveBeenCalledWith(
            body,
            { userId: 'user-1', workId: 'w-1', providerOverride: 'p-override' },
            res,
        );
        expect(service.handleCompletion).not.toHaveBeenCalled();
    });

    it('non-streaming branch returns JSON via res.json', async () => {
        const body = { stream: false, messages: [] } as any;
        const result = { id: 'r-1' } as any;
        service.handleCompletion.mockResolvedValue(result);

        await controller.chatCompletions(auth, undefined, undefined, body, res);

        expect(service.handleCompletion).toHaveBeenCalledWith(body, {
            userId: 'user-1',
            workId: undefined,
            providerOverride: undefined,
        });
        expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/json');
        expect(res.json).toHaveBeenCalledWith(result);
        expect(service.handleStreamingCompletion).not.toHaveBeenCalled();
    });

    it('answers 402 with the cap when the account reached its monthly cap', async () => {
        const refusal = new BudgetExceededException({
            workId: null,
            scope: 'account',
            currentSpendCents: 5_012,
            capCents: 5_000,
            currency: 'usd',
            resetsAt: '2026-11-01T00:00:00.000Z',
        });
        service.handleCompletion.mockRejectedValue(refusal);

        await controller.chatCompletions(
            auth,
            undefined,
            undefined,
            { messages: [] } as never,
            res,
        );

        expect(res.status).toHaveBeenCalledWith(402);
        expect(res.json).toHaveBeenCalledWith({
            error: expect.objectContaining({ capCents: 5_000 }),
        });
    });

    it.each([
        ['global', 'work_budget_exceeded'],
        ['a-later-scope', 'budget_exceeded'],
    ])('answers 402 when a cap of scope %s refused the call', async (scope, code) => {
        const refusal = new BudgetExceededException({
            workId: 'w-1',
            scope: scope as never,
            currentSpendCents: 2_010,
            capCents: 2_000,
            currency: 'usd',
        });
        service.handleCompletion.mockRejectedValue(refusal);
        service.workBudgetReader.mockResolvedValue({ workName: 'Garden shop', canRaiseCap: true });

        await controller.chatCompletions(auth, undefined, 'w-1', { messages: [] } as never, res);

        expect(res.status).toHaveBeenCalledWith(402);
        const { error } = res.json.mock.calls[0][0] as { error: Record<string, unknown> };
        expect(error).toMatchObject({ type: 'budget_exceeded', code });
        expect(error.message).toBeTruthy();
    });

    it('treats missing stream flag as non-streaming', async () => {
        const body = { messages: [] } as any;
        service.handleCompletion.mockResolvedValue({} as any);

        await controller.chatCompletions(auth, undefined, undefined, body, res);

        expect(service.handleCompletion).toHaveBeenCalled();
        expect(service.handleStreamingCompletion).not.toHaveBeenCalled();
    });

    it('forwards optional headers through facadeOptions', async () => {
        const body = { stream: false, messages: [] } as any;
        service.handleCompletion.mockResolvedValue({} as any);

        await controller.chatCompletions(auth, 'override-x', 'work-99', body, res);

        expect(service.handleCompletion).toHaveBeenCalledWith(body, {
            userId: 'user-1',
            workId: 'work-99',
            providerOverride: 'override-x',
        });
    });

    /**
     * Platform demo mode (R39): the web's assistant chat calls this route, and the AI facade
     * refuses a demo call with a `DemoError` (`DEMO_AI_QUOTA`, `DEMO_AI_BUSY`,
     * `DEMO_MODEL_UNAVAILABLE`, …). Before a byte is written it goes on to the global
     * `DemoErrorFilter`, which answers with the error's own status and `code`. Every other error
     * keeps the 422 envelope, and with `DEMO` unset nothing changes at all.
     */
    describe('errors', () => {
        const savedDemo = process.env.DEMO;
        afterEach(() => {
            if (savedDemo === undefined) delete process.env.DEMO;
            else process.env.DEMO = savedDemo;
        });

        const refusals = (): DemoError[] => [
            new DemoQuotaExceededError('sandbox'),
            new DemoQuotaExceededError('day'),
            new DemoRateLimitedError(4_000),
            new DemoModelNotAllowedError('openai/gpt-4o'),
            new DemoModelUnavailableError('google/gemma-4-31b-it:free'),
        ];

        it.each([false, true])(
            'with DEMO on, hands a demo refusal to DemoErrorFilter (stream: %s)',
            async (stream) => {
                process.env.DEMO = 'true';
                for (const refusal of refusals()) {
                    jest.clearAllMocks();
                    service.handleCompletion.mockRejectedValue(refusal);
                    service.handleStreamingCompletion.mockRejectedValue(refusal);

                    await expect(
                        controller.chatCompletions(
                            auth,
                            undefined,
                            undefined,
                            { stream, messages: [] } as any,
                            res,
                        ),
                    ).rejects.toBe(refusal);

                    // The filter's JSON answer, not the event stream a streaming call set up.
                    expect(res.setHeader).toHaveBeenLastCalledWith(
                        'Content-Type',
                        'application/json',
                    );
                    expect(res.status).not.toHaveBeenCalled();
                    expect(res.json).not.toHaveBeenCalled();
                    expect(res.destroy).not.toHaveBeenCalled();
                }
            },
        );

        it('with DEMO on, keeps the 422 envelope for any other error', async () => {
            process.env.DEMO = 'true';
            service.handleCompletion.mockRejectedValue(new Error('no provider configured'));

            await controller.chatCompletions(
                auth,
                undefined,
                undefined,
                { messages: [] } as any,
                res,
            );

            expect(res.status).toHaveBeenCalledWith(422);
            expect(res.json).toHaveBeenCalledWith({
                error: { message: 'no provider configured', type: 'provider_unavailable' },
            });
        });

        it('with DEMO on, a refusal after the stream started still aborts it, as before', async () => {
            process.env.DEMO = 'true';
            const refusal = new DemoModelUnavailableError('m:free');
            service.handleStreamingCompletion.mockImplementation(async () => {
                res.headersSent = true;
                throw refusal;
            });

            await controller.chatCompletions(
                auth,
                undefined,
                undefined,
                { stream: true, messages: [] } as any,
                res,
            );

            expect(res.destroy).toHaveBeenCalledWith(refusal);
            expect(res.status).not.toHaveBeenCalled();
        });

        it.each([undefined, 'false', ''])(
            'with DEMO unset (%s), every error keeps the 422 envelope exactly as before',
            async (demo) => {
                if (demo === undefined) delete process.env.DEMO;
                else process.env.DEMO = demo;
                for (const error of [...refusals(), new Error('upstream down')]) {
                    jest.clearAllMocks();
                    service.handleCompletion.mockRejectedValue(error);

                    await controller.chatCompletions(
                        auth,
                        undefined,
                        undefined,
                        { messages: [] } as any,
                        res,
                    );

                    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/json');
                    expect(res.status).toHaveBeenCalledWith(422);
                    expect(res.json).toHaveBeenCalledWith({
                        error: { message: error.message, type: 'provider_unavailable' },
                    });
                }
            },
        );
    });
});
