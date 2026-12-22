import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const spinnerOutput = vi.hoisted(() => [] as unknown[]);

vi.mock('ora', () => ({
    default: (text?: unknown) => {
        spinnerOutput.push(text);
        const record = (value?: unknown) => spinnerOutput.push(value);
        const spinner = { start: () => spinner, succeed: vi.fn(record), fail: vi.fn(record) };
        return spinner;
    },
}));

import { registerCommand } from '../register';

class ProcessExit extends Error {
    constructor(readonly code: number | string | null | undefined) {
        super(`process.exit(${code})`);
    }
}

describe('work register: a request that never reaches the API', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new ProcessExit(code);
        });
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('exits 1, like a refused request', async () => {
        const parsing = registerCommand.parseAsync(
            [
                '--repo',
                'https://github.com/example-org/example-repo',
                '--github-token',
                'ghp_exampletoken1234567890',
                '--api-url',
                'https://api.example.com',
            ],
            { from: 'user' },
        );

        await expect(parsing).rejects.toEqual(new ProcessExit(1));
    });
});

describe('work register: the webhook secret of a new registration', () => {
    const WEBHOOK_SECRET = 'example-webhook-secret-0123456789';
    const ACCEPTED = {
        onboardingId: 'onb_example',
        workId: 'work_example',
        status: 'queued',
        subdomain: 'example-repo',
        statusUrl: 'https://api.example.com/api/register-work/onb_example',
    };

    beforeEach(() => {
        spinnerOutput.length = 0;
        for (const method of ['log', 'error', 'warn', 'info', 'debug'] as const) {
            vi.spyOn(console, method).mockImplementation(() => undefined);
        }
        vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
        vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new ProcessExit(code);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function respondWith(body: Record<string, unknown>): void {
        const response = new Response(JSON.stringify(body), { status: 202 });
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    }

    async function register(): Promise<void> {
        const parsing = registerCommand.parseAsync(
            [
                '--repo',
                'https://github.com/example-org/example-repo',
                '--github-token',
                'ghp_exampletoken1234567890',
                '--webhook-url',
                'https://hooks.example.com/ever-works',
                '--api-url',
                'https://api.example.com',
            ],
            { from: 'user' },
        );
        await parsing.catch(() => undefined);
    }

    function printed(output: (...args: never[]) => unknown): string[] {
        const calls = vi.mocked(output).mock.calls as unknown[][];
        return calls.map((args) => args.map(String).join(' '));
    }

    function printedOutsideConsoleLog(): string[] {
        return [
            ...printed(console.error),
            ...printed(console.warn),
            ...printed(console.info),
            ...printed(console.debug),
            ...printed(process.stdout.write),
            ...printed(process.stderr.write),
            ...spinnerOutput.map(String),
        ];
    }

    it('prints the secret once, says it is shown only this time, and prints it nowhere else', async () => {
        respondWith({ ...ACCEPTED, webhookSecret: WEBHOOK_SECRET });

        await register();

        expect(process.exit).toHaveBeenNthCalledWith(1, 0);
        const lines = printed(console.log);
        const secretLines = lines.filter((line) => line.includes(WEBHOOK_SECRET));
        expect(secretLines).toHaveLength(1);
        expect(secretLines[0]).toContain('Webhook secret');
        expect(lines.some((line) => line.includes('shown only this time'))).toBe(true);
        expect(lines.some((line) => line.includes('Store it now'))).toBe(true);
        const elsewhere = printedOutsideConsoleLog();
        expect(elsewhere.filter((text) => text.includes(WEBHOOK_SECRET))).toEqual([]);
    });

    it('prints no secret lines when the API returned no secret', async () => {
        respondWith(ACCEPTED);

        await register();

        expect(process.exit).toHaveBeenNthCalledWith(1, 0);
        const lines = printed(console.log);
        expect(lines.some((line) => line.includes('Webhook secret'))).toBe(false);
        expect(lines.some((line) => line.includes('shown only this time'))).toBe(false);
    });
});
