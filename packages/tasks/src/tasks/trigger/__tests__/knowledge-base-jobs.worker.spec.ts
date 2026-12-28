import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import superjson from 'superjson';

/**
 * The Knowledge Base jobs in the container the worker really boots, against a stub of the API's
 * internal endpoint. The worker owns no database, so a service a task asks its container for and
 * the container lacks fails every run, and a spec that mocks the container cannot see it.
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
import '../kb-normalize-video.task';
import '../kb-transcribe.task';
import '../kb-reembed-work.task';

const PAYLOAD = {
    workId: '00000000-0000-4000-8000-000000000001',
    documentId: '00000000-0000-4000-8000-0000000000aa',
};

const REEMBED_PAYLOAD = {
    workId: PAYLOAD.workId,
    previousModel: 'small',
    newModel: 'large',
    newDims: 3072,
};

const REEMBEDDED = {
    workId: PAYLOAD.workId,
    documentsReembedded: 2,
    documentsSkipped: 1,
    chunksReembedded: 5,
    fromModel: 'small',
    toModel: 'large',
    durationMs: 40,
};

const RECORDING = {
    workId: PAYLOAD.workId,
    uploadId: '00000000-0000-4000-8000-0000000000bb',
};

const TRANSCRIBED = {
    status: 'completed',
    documentId: PAYLOAD.documentId,
    providerId: 'whisper-1',
    durationSeconds: 60,
    tokensUsed: 0,
};

const EMBEDDED = { status: 'completed', chunkCount: 2, model: 'test-embedding' };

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

describe('the Knowledge Base jobs in the real worker', () => {
    let api: Server;
    let apiIsOlder: boolean;
    let calls: RemoteCall[];
    let files: string[];
    let results: Record<string, unknown>;
    const savedUrl = process.env.TRIGGER_INTERNAL_API_URL;
    const savedSecret = process.env.TRIGGER_INTERNAL_SECRET;

    const runTask = (taskId: string, payload: unknown) =>
        h.tasks.find(({ id }) => id === taskId)!.run(payload);
    const embed = () => runTask('kb-embed-document', PAYLOAD);
    const reembed = () => runTask('kb-reembed-work', REEMBED_PAYLOAD);

    beforeAll(async () => {
        api = createServer(async (request, response) => {
            if (request.url?.startsWith('/kb-recordings/')) {
                files.push(`${request.method} ${request.url}`);
                response.end('picture and sound');
                return;
            }
            const body = JSON.parse((await readBody(request)) || '{}');
            response.setHeader('content-type', 'application/json');

            const isKnown = body.name === 'KnowledgeBaseJobs' && body.method in results;
            if (isKnown && !apiIsOlder) {
                calls.push({
                    name: body.name,
                    method: body.method,
                    args: superjson.deserialize(body.args) as unknown[],
                });
                const answer = superjson.serialize({
                    status: 'done',
                    result: results[body.method],
                });
                response.end(JSON.stringify({ result: answer }));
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
        files = [];
        results = {
            embedDocument: EMBEDDED,
            reembedWork: REEMBEDDED,
            transcribeRecording: TRANSCRIBED,
            failRecording: null,
        };
    });

    it('hands the two ids to the API and gives its outcome', async () => {
        await expect(embed()).resolves.toEqual({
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
        await embed();
        await embed();

        const [first, second] = calls.map(({ args }) => args[2]);
        expect(first).not.toBe(second);
    }, 180_000);

    it('hands a Work and its models to the API to embed it anew', async () => {
        await expect(reembed()).resolves.toEqual({ status: 'completed', ...REEMBEDDED });

        expect(calls).toEqual([
            {
                name: 'KnowledgeBaseJobs',
                method: 'reembedWork',
                args: [
                    PAYLOAD.workId,
                    { previousModel: 'small', newModel: 'large', newDims: 3072 },
                    expect.any(String),
                ],
            },
        ]);
    }, 180_000);

    it('acks a Work whose new vectors the store refuses, instead of trying again', async () => {
        results.reembedWork = { ...REEMBEDDED, skippedReason: 'vector-size-not-supported' };

        await expect(reembed()).resolves.toEqual({
            status: 'skipped',
            reason: 'vector-size-not-supported',
            workId: PAYLOAD.workId,
        });
    }, 180_000);

    it('asks the API to turn a recording into text', async () => {
        await expect(runTask('kb-transcribe', RECORDING)).resolves.toEqual({
            ...TRANSCRIBED,
            ...RECORDING,
        });

        expect(calls).toEqual([
            {
                name: 'KnowledgeBaseJobs',
                method: 'transcribeRecording',
                args: [RECORDING.workId, RECORDING.uploadId, expect.any(String)],
            },
        ]);
    }, 180_000);

    it('gets the video from the API, and says on its row that nothing converts it', async () => {
        const saved = process.env.KB_FFMPEG_BIN;
        process.env.KB_FFMPEG_BIN = 'no-such-ffmpeg';
        try {
            const video = { ...RECORDING, mediaKind: 'video' };
            await expect(runTask('kb-normalize-video', video)).resolves.toEqual({
                status: 'failed',
                reason: 'no-converter',
                ...RECORDING,
            });
        } finally {
            if (saved === undefined) delete process.env.KB_FFMPEG_BIN;
            else process.env.KB_FFMPEG_BIN = saved;
        }

        expect(files).toEqual([
            `GET /kb-recordings/${RECORDING.workId}/${RECORDING.uploadId}/original`,
        ]);
        expect(calls).toEqual([
            {
                name: 'KnowledgeBaseJobs',
                method: 'failRecording',
                args: [RECORDING.workId, RECORDING.uploadId, 'no-converter'],
            },
        ]);
    }, 180_000);

    it.each([
        ['kb-embed-document', embed],
        ['kb-reembed-work', reembed],
    ])(
        'fails at once against an older API, and says what to deploy: %s',
        async (_id, run) => {
            apiIsOlder = true;

            await expect(run()).rejects.toThrow(
                'The API is older than this job worker, deploy the API first',
            );
        },
        180_000,
    );
});
