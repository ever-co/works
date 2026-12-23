// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

const runAgent = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai/agent', () => ({ runAgent }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie: async () => 'test' }));
vi.mock('@/lib/ai/persistence', () => ({ saveConversationMessages: vi.fn() }));
vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.example' }));

async function post(extra: Record<string, unknown>) {
    const messages = [{ role: 'user', id: 'a', parts: [{ type: 'text', text: 'hello' }] }];
    const body = JSON.stringify({ messages, providerOverride: 'openrouter', ...extra });
    return POST(new Request('http://web.example/api/chat', { method: 'POST', body }));
}

beforeEach(() => {
    runAgent.mockReset();
    runAgent.mockResolvedValue({
        consumeStream: () => undefined,
        toUIMessageStreamResponse: () => new Response('ok'),
    });
});

it('hands the language of the page to the agent', async () => {
    await post({ locale: 'de' });
    expect(runAgent).toHaveBeenCalledWith(expect.objectContaining({ locale: 'de' }));
});

it.each([{}, { locale: null }, { locale: { a: 1 } }, { locale: 'x'.repeat(200) }])(
    'answers a chat without a usable language: %j',
    async (extra) => {
        const response = await post(extra);
        expect(response.status).toBe(200);
        expect(runAgent).toHaveBeenCalledWith(expect.objectContaining({ locale: undefined }));
    },
);
