import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import superjson from 'superjson';

/**
 * `kb-embed-document` in the container the worker really boots, against a stub of the API's
 * internal endpoint. The worker owns no database, so a service the task asks its container for
 * and the container lacks fails every run, and a spec that mocks the container cannot see it.
 */

const h = vi.hoisted(() => ({
    tasks: [] as Array<{ id: string; run: (payload: unknown) => Promise<unknown> }>,
}));

vi.mock('@trigger.dev/sdk', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    task: (definition: (typeof h.tasks)[number]) => {
        h.tasks.push(definition);
        return definition;
    },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn() },
}));

import '../kb-embed-document.task';

const PAYLOAD = {
    workId: '00000000-0000-4000-8000-000000000001',
    documentId: '00000000-0000-4000-8000-0000000000aa',
};

interface RemoteCall {
    name: string;
    method: string;
    args: unknown[];
}

async function readBody(request: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
}

describe('kb-embed-document in the real worker', () => {
    let api: Server;
    let apiIsOlder: boolean;
    let calls: RemoteCall[];
    const savedUrl = process.env.TRIGGER_INTERNAL_API_URL;
    const savedSecret = process.env.TRIGGER_INTERNAL_SECRET;

    const run = () => h.tasks.find(({ id }) => id === 'kb-embed-document')!.run(PAYLOAD);

    beforeAll(async () => {
        api = createServer(async (request, response) => {
            const body = JSON.parse((await readBody(request)) || '{}');
            response.setHeader('content-type', 'application/json');

            const isEmbedCall =
                body.name === 'KnowledgeBaseJobs' && body.method === 'embedDocument';
            if (isEmbedCall && !apiIsOlder) {
                calls.push({
                    name: body.name,
                    method: body.method,
                    args: superjson.deserialize(body.args) as unknown[],
                });
                const answer = {
                    status: 'done',
                    result: { status: 'completed', chunkCount: 2, model: 'test-embedding' },
                };
                response.end(JSON.stringify({ result: superjson.serialize(answer) }));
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
        process.env.TRIGGER_INTERNAL_SECRET = 'kb-embed-worker-spec-secret';
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => api.close(() => resolve()));
        if (savedUrl === undefined) delete process.env.TRIGGER_INTERNAL_API_URL;
        else process.env.TRIGGER_INTERNAL_API_URL = savedUrl;
        if (savedSecret === undefined) delete process.env.TRIGGER_INTERNAL_SECRET;
        else process.env.TRIGGER_INTERNAL_SECRET = savedSecret;
    });

    beforeEach(() => {
        apiIsOlder = false;
        calls = [];
    });

    it('hands the two ids to the API and gives its outcome', async () => {
        await expect(run()).resolves.toEqual({
            status: 'completed',
            chunkCount: 2,
            model: 'test-embedding',
            ...PAYLOAD,
        });

        expect(calls).toEqual([
            {
                name: 'KnowledgeBaseJobs',
                method: 'embedDocument',
                args: [PAYLOAD.workId, PAYLOAD.documentId, expect.any(String)],
            },
        ]);
    }, 180_000);

    it('names every attempt, so a retry is not answered with the failure before it', async () => {
        await run();
        await run();

        const [first, second] = calls.map(({ args }) => args[2]);
        expect(first).not.toBe(second);
    }, 180_000);

    it('fails at once against an older API, and says what to deploy', async () => {
        apiIsOlder = true;

        await expect(run()).rejects.toThrow(
            'The API is older than this job worker, deploy the API first',
        );
    }, 180_000);
});
