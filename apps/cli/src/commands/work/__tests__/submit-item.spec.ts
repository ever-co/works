import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prompt = vi.hoisted(() => vi.fn());
const terminal = vi.hoisted(() => ({ canAsk: vi.fn(() => false) }));
const api = vi.hoisted(() => ({ getWorks: vi.fn(), getWork: vi.fn(), submitItem: vi.fn() }));

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => undefined),
    getCredentials: vi.fn(async () => ({ token: 'token' })),
}));
vi.mock('../../../services/api.service', () => ({ getApiService: () => api }));
vi.mock('../../../utils/terminal', () => terminal);

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

const POST = ['--name', 'First post', '--description', 'Hello', '--category', 'News'];

describe('works work submit-item', () => {
    let written: string;

    /** The command keeps the options of an earlier call, so each run gets a new one. */
    const run = async (kind: string | undefined, args: string[]) => {
        const work = { id: 'work-1', slug: 'notes', name: 'Notes', userRole: 'owner', kind };
        api.getWorks.mockResolvedValue({ works: [work], total: 1 });
        api.getWork.mockResolvedValue({ work });
        vi.resetModules();
        const { submitItemCommand } = await import('../submit-item');
        written = '';
        let code = 0;
        try {
            await submitItemCommand.parseAsync(['notes', ...args], { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            code = error.code;
        }
        return code;
    };
    const runJson = async (kind: string | undefined, args: string[]) => {
        const code = await run(kind, [...args, '--yes', '--json']);
        return { code, output: JSON.parse(written) };
    };
    const sent = () =>
        JSON.parse(JSON.stringify(api.submitItem.mock.calls.map(([, item]) => item)));

    beforeEach(() => {
        vi.clearAllMocks();
        terminal.canAsk.mockReturnValue(false);
        api.submitItem.mockResolvedValue({ status: 'success', slug: 'notes', item_name: 'x' });
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            written += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Exit(Number(code));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(['blog', 'website', 'knowledge-base'])(
        'adds an item without a link to a %s',
        async (kind) => {
            const { code } = await runJson(kind, POST);

            expect(code).toBe(0);
            expect(sent()).toEqual([
                {
                    name: 'First post',
                    description: 'Hello',
                    category: 'News',
                    pay_and_publish_now: true,
                },
            ]);
        },
    );

    it('names the kind when an item needs a link', async () => {
        const { code, output } = await runJson('directory', POST);

        expect(code).toBe(2);
        expect(output.error.details.problems).toEqual([
            {
                option: '--url',
                message: 'A Work of the kind "directory" needs a link for each item',
            },
        ]);
        expect(api.submitItem).not.toHaveBeenCalled();
    });

    it('gives a product its price, and refuses one in any other Work', async () => {
        const mug = [...POST, '--url', 'https://example.com/mug', '--price', '$24.00'];

        await runJson('store', mug);
        const refused = await runJson('directory', mug);

        expect(sent()).toMatchObject([{ source_url: 'https://example.com/mug', price: '$24.00' }]);
        expect(refused.code).toBe(2);
        expect(refused.output.error.details.problems).toEqual([
            { option: '--price', message: 'Only a store has prices' },
        ]);
    });

    it('leaves the price to an API that does not say the kind', async () => {
        await runJson(undefined, [
            ...POST,
            '--url',
            'https://example.com/mug',
            '--price',
            '$24.00',
        ]);

        expect(sent()).toMatchObject([{ price: '$24.00' }]);
    });

    it('checks each item of a file against the kind before it sends one', async () => {
        const folder = mkdtempSync(join(tmpdir(), 'submit-item-'));
        const file = join(folder, 'items.json');
        const text = { description: 'Hello', category: 'News' };
        writeFileSync(
            file,
            JSON.stringify([
                { ...text, name: 'Linked', url: 'https://example.com/a' },
                { ...text, name: 'Plain', price: '$1.00' },
            ]),
        );
        try {
            const { code, output } = await runJson('directory', ['--file', file]);

            expect(code).toBe(2);
            expect(output.error.details.problems.map(({ message }) => message)).toEqual([
                'Item 2 (Plain): A Work of the kind "directory" needs a link for each item',
                'Item 2 (Plain): Only a store has prices',
            ]);
            expect(api.submitItem).not.toHaveBeenCalled();
        } finally {
            rmSync(folder, { recursive: true });
        }
    });

    it.each([
        ['store', { source_url: 'Item URL:', price: 'Price, for example $24.00 (optional):' }],
        ['blog', { source_url: 'Item URL (optional):' }],
    ])('asks for what an item of a %s has', async (kind, asked) => {
        terminal.canAsk.mockReturnValue(true);
        prompt.mockResolvedValue({ featured: false, proceed: false });

        await run(kind, POST);

        const [questions] = prompt.mock.calls[0];
        const texts = questions.map(({ name, message }) => [name, message]);
        const aboutKind = texts.filter(([name]) => name === 'source_url' || name === 'price');
        expect(Object.fromEntries(aboutKind)).toEqual(asked);
    });
});
