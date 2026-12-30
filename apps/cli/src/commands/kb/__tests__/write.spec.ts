import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));

vi.mock('../../../services/http-client', () => ({ getHttpClient: () => http }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => ({ token: 'token' })),
    getCredentials: vi.fn(async () => ({ token: 'token' })),
}));

import { createCommand } from '../create';
import { updateCommand } from '../update';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

const WORK = '11111111-1111-4111-8111-111111111111';
const DOCUMENTS = `/works/${WORK}/kb/documents`;
const READ_HASH = 'a'.repeat(64);
const OLD_HASH = 'b'.repeat(64);

const voice = {
    id: '22222222-2222-4222-8222-222222222222',
    path: 'brand/voice.md',
    title: 'Voice',
    class: 'brand',
    status: 'active',
    body: 'We are friendly.',
    contentHash: READ_HASH,
};

const refusal = (status: number, data: object) => ({ response: { status, data } });

describe('kb create and kb update', () => {
    const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;
    let folder: string;
    let file: string;
    let printed: string;
    let failed: string;
    /** What the Work has at the path or id that is asked for. */
    let stored: object | null;

    const run = async (command: Command, ...args: string[]): Promise<number> => {
        printed = '';
        failed = '';
        try {
            await command.parseAsync([WORK, ...args], { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            return error.code;
        }
        return 0;
    };

    beforeEach(() => {
        // Commander keeps the options of the last run on the command.
        ['title', 'class', 'status', 'file', 'basedOn', 'json'].forEach((option) => {
            createCommand.setOptionValue(option, undefined);
            updateCommand.setOptionValue(option, undefined);
        });
        folder = mkdtempSync(join(tmpdir(), 'works-kb-'));
        file = join(folder, 'voice.md');
        writeFileSync(file, '\uFEFF# Voice\n\nWe are brief.\n');
        stored = voice;

        const work = { id: WORK, slug: 'recipes', name: 'Recipes', userRole: 'editor' };
        http.get.mockImplementation(async (url: string) => {
            if (url === `/works/${WORK}`) return { data: { work } };
            if (stored) return { data: stored };
            throw refusal(404, { message: 'KB document not found' });
        });
        vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
            printed += `${parts.join(' ')}\n`;
        });
        vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
            failed += `${parts.join(' ')}\n`;
        });
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            printed += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Exit(Number(code));
        });
    });

    afterEach(() => {
        Object.defineProperty(process, 'stdin', stdin);
        vi.restoreAllMocks();
        vi.resetAllMocks();
        rmSync(folder, { recursive: true, force: true });
    });

    it('creates a document from a file, in the class of its folder', async () => {
        stored = null;
        http.post.mockResolvedValue({ data: voice });

        const code = await run(
            createCommand,
            ...['brand/voice.md', '--title', 'Voice', '--file', file, '--json'],
        );

        expect(code).toBe(0);
        expect(http.post).toHaveBeenCalledWith(DOCUMENTS, {
            path: 'brand/voice.md',
            title: 'Voice',
            class: 'brand',
            body: '# Voice\n\nWe are brief.\n',
        });
        expect(JSON.parse(printed)).toEqual({ ok: true, data: voice });
    });

    it('makes no second document at a path that is taken', async () => {
        const code = await run(createCommand, 'brand/voice.md', '--title', 'Voice', '--file', file);

        expect(code).toBe(1);
        expect(failed).toContain('works kb update');
        expect(http.post).not.toHaveBeenCalled();
    });

    it('does not call it done when the API had to save at another path', async () => {
        stored = null;
        http.post.mockResolvedValue({ data: { ...voice, path: 'brand/voice-2.md' } });

        const code = await run(
            createCommand,
            ...['brand/voice.md', '--title', 'Voice', '--file', file, '--json'],
        );

        expect(code).toBe(1);
        const { error } = JSON.parse(printed);
        expect(error.details).toEqual({ id: voice.id, path: 'brand/voice-2.md' });
        expect(error.hint).toContain('saved at brand/voice-2.md');
    });

    it('names everything that is missing or wrong before it asks the API', async () => {
        expect(await run(createCommand, 'voice.md')).toBe(2);

        expect(failed).toContain('<path>');
        expect(failed).toContain('--title');
        expect(failed).toContain('--file');
        expect(http.get).not.toHaveBeenCalled();
    });

    it('sends only what was given, with the version of the text it read', async () => {
        Object.defineProperty(process, 'stdin', { value: Readable.from(['New text']) });
        http.patch.mockResolvedValue({ data: voice });

        expect(await run(updateCommand, 'brand/voice.md', '--file', '-')).toBe(0);

        expect(http.get).toHaveBeenCalledWith(`${DOCUMENTS}/brand%2Fvoice.md`);
        const headers = { 'x-kb-base-content-hash': READ_HASH };
        const address = `${DOCUMENTS}/${voice.id}`;
        expect(http.patch).toHaveBeenCalledWith(address, { body: 'New text' }, { headers });
    });

    it('needs no version for a new title or status', async () => {
        http.patch.mockResolvedValue({ data: voice });

        const code = await run(
            updateCommand,
            ...['brand/voice.md', '--title', 'Our voice', '--status', 'draft'],
        );

        expect(code).toBe(0);
        const changes = { title: 'Our voice', status: 'draft' };
        expect(http.patch.mock.calls[0].slice(1)).toEqual([changes, { headers: {} }]);
    });

    it('does not write over a text somebody else saved since', async () => {
        const conflict = { code: 'KbContentConflict', message: 'Edit conflict.' };
        http.patch.mockRejectedValue(refusal(409, conflict));

        const code = await run(
            updateCommand,
            ...['brand/voice.md', '--file', file, '--based-on', OLD_HASH],
        );

        expect(code).toBe(1);
        const { headers } = http.patch.mock.calls[0][2];
        expect(headers['x-kb-base-content-hash']).toBe(OLD_HASH);
        expect(failed).toContain('Edit conflict. Nothing was saved.');
    });

    it('says in the words of the API that a document is locked', async () => {
        const message = 'KB document is locked (mode=full); unlock before editing: brand/voice.md';
        http.patch.mockRejectedValue(refusal(403, { message }));

        expect(await run(updateCommand, 'brand/voice.md', '--file', file, '--json')).toBe(1);
        const { error } = JSON.parse(printed);
        expect(error).toMatchObject({ code: 'permission_denied', hint: message });
    });

    it('refuses an unknown path and an empty text', async () => {
        writeFileSync(file, '\n');
        expect(await run(updateCommand, 'brand/voice.md', '--file', file)).toBe(2);
        expect(failed).toContain('The text is empty');

        stored = null;
        writeFileSync(file, 'Text');
        expect(await run(updateCommand, 'brand/voise.md', '--file', file)).toBe(1);
        expect(failed).toContain('no document "brand/voise.md"');
        expect(http.patch).not.toHaveBeenCalled();
    });
});
