import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prompt = vi.hoisted(() => vi.fn());
const canAsk = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
    getWork: vi.fn(),
    getWorkItems: vi.fn(),
    readWorkConfig: vi.fn(),
    getItemExportSettings: vi.fn(),
    exportItems: vi.fn(),
    getItemImportSettings: vi.fn(),
    checkItemImport: vi.fn(),
    importItems: vi.fn(),
}));

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../../auth', () => ({
    requireAuth: vi.fn(async () => ({ token: 'token' })),
    getCredentials: vi.fn(async () => ({ token: 'token' })),
}));
vi.mock('../../../../services/api.service', () => ({ getApiService: () => api }));
vi.mock('../../../../utils/terminal', () => ({ canAsk }));

import { exportItemsCommand } from '../export';
import { importItemsCommand } from '../import';
import { listItemsCommand } from '../list';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

const WORK = '5c1f0f0e-7a53-4a5e-9f0a-3d1d0c6f2b11';

const OPTIONS = {
    list: ['search', 'category', 'all', 'json'],
    export: ['output', 'format', 'force', 'json'],
    import: ['file', 'updateExisting', 'check', 'yes', 'json'],
};

const lamp = {
    rowIndex: 0,
    valid: true,
    errors: [],
    warnings: [],
    data: { name: 'Lamp' },
    emptied: ['tags'],
};
const chair = { ...lamp, rowIndex: 1, data: { name: 'Chair' }, duplicate: { slug: 'chair' } };
const broken = {
    rowIndex: 2,
    valid: false,
    errors: ['source_url is required'],
    warnings: [],
    data: { name: 'Table' },
};

const checked = (...validationResults: object[]) => ({
    headers: ['name', 'url', 'Price'],
    suggestedMapping: { name: 'name', url: 'source_url' },
    validationResults,
});

describe('work items', () => {
    let folder: string;
    let printed: string;
    let failed: string;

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

    const forget = (command: Command, options: string[]) =>
        options.forEach((option) => command.setOptionValue(option, undefined));

    beforeEach(() => {
        // Commander keeps the options of the last run on the command.
        forget(listItemsCommand, OPTIONS.list);
        listItemsCommand.setOptionValue('limit', '20');
        forget(exportItemsCommand, OPTIONS.export);
        forget(importItemsCommand, OPTIONS.import);
        folder = mkdtempSync(join(tmpdir(), 'works-items-'));

        canAsk.mockReturnValue(false);
        const work = { id: WORK, slug: 'products', name: 'Products', userRole: 'owner' };
        api.getWork.mockResolvedValue({ work });
        api.getItemExportSettings.mockResolvedValue({ export_enabled: true });
        api.getItemImportSettings.mockResolvedValue({ import_enabled: true });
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
        vi.restoreAllMocks();
        vi.resetAllMocks();
        rmSync(folder, { recursive: true, force: true });
    });

    describe('list', () => {
        const items = [
            {
                name: 'Desk lamp',
                slug: 'desk-lamp',
                description: 'Bright',
                category: 'Home Office',
            },
            { name: 'Chair', slug: 'chair', description: 'For a desk', category: ['home-office'] },
            { name: 'Pan', slug: 'pan', description: 'Iron', category: 'Kitchen' },
        ];

        it('finds items by text and by the name or the id of their category', async () => {
            api.getWorkItems.mockResolvedValue({ status: 'success', items });

            const code = await run(
                listItemsCommand,
                ...['--search', 'DESK', '--category', 'home office', '--limit', '1', '--json'],
            );

            expect(code).toBe(0);
            const { data } = JSON.parse(printed);
            expect(data.total).toBe(2);
            expect(data.items.map((item: { slug: string }) => item.slug)).toEqual(['desk-lamp']);
        });

        it.each([
            ['food-drink', 'Food & Drink', 1],
            ['Food & Drink', 'food-drink', 1],
            ['C#', 'C++', 0],
        ])('an item in "%s" is found with --category "%s": %i', async (category, wanted, total) => {
            const [item] = items;
            api.getWorkItems.mockResolvedValue({
                status: 'success',
                items: [{ ...item, category }],
            });

            expect(await run(listItemsCommand, '--category', wanted, '--json')).toBe(0);
            expect(JSON.parse(printed).data.total).toBe(total);
        });

        it('does not call a Work empty whose repository cannot be read', async () => {
            api.getWorkItems.mockResolvedValue({ status: 'success', items: [], unavailable: true });

            expect(await run(listItemsCommand)).toBe(1);
            expect(failed).toContain('could not be read');
        });
    });

    describe('export', () => {
        const csv = Buffer.from('"name"\r\n"Lamp"\r\n');

        it('writes nothing but the items to standard output', async () => {
            api.exportItems.mockResolvedValue(csv);

            expect(await run(exportItemsCommand)).toBe(0);
            expect(printed).toBe(csv.toString());
        });

        it('takes the format from the name of the file and keeps a file that exists', async () => {
            const file = join(folder, 'items.xlsx');
            api.exportItems.mockResolvedValue(Buffer.from('new'));
            writeFileSync(file, 'old');

            expect(await run(exportItemsCommand, '--output', file)).toBe(2);
            expect(readFileSync(file, 'utf8')).toBe('old');
            expect(api.exportItems).not.toHaveBeenCalled();

            expect(await run(exportItemsCommand, '--output', file, '--force')).toBe(0);
            expect(readFileSync(file, 'utf8')).toBe('new');
            expect(api.exportItems).toHaveBeenCalledWith(WORK, 'xlsx');
        });

        it('says where to switch the export on', async () => {
            api.getItemExportSettings.mockResolvedValue({ export_enabled: false });
            api.readWorkConfig.mockResolvedValue({ config: { settings: {} } });

            expect(await run(exportItemsCommand)).toBe(1);
            expect(failed).toContain('"Enable item export"');
            expect(api.exportItems).not.toHaveBeenCalled();
        });

        it.each([
            ['nothing is known', { config: null, unavailable: true }],
            ['it was on the last time', { config: { settings: { export_enabled: true } } }],
        ])('does not call it switched off for an unreadable repository: %s', async (_, answer) => {
            api.getItemExportSettings.mockResolvedValue({ export_enabled: false });
            api.readWorkConfig.mockResolvedValue(answer);

            expect(await run(exportItemsCommand)).toBe(1);
            expect(failed).toContain('could not be read');
            expect(failed).not.toContain('switched off');
        });

        it('keeps the last good file when the switch is not known', async () => {
            const last = join(folder, 'last-good.csv');
            writeFileSync(last, 'name\nLamp\n');
            api.getItemExportSettings.mockResolvedValue({
                export_enabled: false,
                unavailable: true,
            });

            expect(await run(exportItemsCommand, '--output', last, '--force')).toBe(1);
            expect(failed).toContain('could not be read');
            expect(readFileSync(last, 'utf8')).toBe('name\nLamp\n');
        });
    });

    describe('import', () => {
        let file: string;

        beforeEach(() => {
            file = join(folder, 'products.csv');
            writeFileSync(file, 'name,url,Price\n');
            const nothingWrong = { created: 1, updated: 0, skipped: 1, errors: [] };
            api.importItems.mockResolvedValue(nothingWrong);
        });

        it('sends the checked rows as they came and ends with 0 when all are accepted', async () => {
            const rows = [lamp, chair];
            api.checkItemImport.mockResolvedValue(checked(...rows));

            const code = await run(importItemsCommand, '--file', file, '--yes', '--json');

            expect(code).toBe(0);
            expect(api.checkItemImport.mock.calls[0][1].name).toBe('products.csv');
            expect(api.importItems).toHaveBeenCalledWith(WORK, {
                rows,
                duplicate_strategy: 'skip',
            });
            const { data } = JSON.parse(printed);
            expect(data).toMatchObject({ new: 1, existing: 1, created: 1, refused: [] });
            expect(data.unusedColumns).toEqual(['Price']);
        });

        it('imports the good rows, names the refused ones and ends with 1', async () => {
            api.checkItemImport.mockResolvedValue(checked(lamp, chair, broken));
            const errors = [{ rowIndex: 1, message: 'The slug is reserved' }];
            api.importItems.mockResolvedValue({ created: 1, updated: 0, skipped: 0, errors });

            const code = await run(
                importItemsCommand,
                ...['--file', file, '--update-existing', '--yes'],
            );

            expect(code).toBe(1);
            expect(api.importItems.mock.calls[0][1].duplicate_strategy).toBe('update');
            expect(printed).toContain('an empty cell takes the value away');
            expect(failed).toContain('2 of 3 rows were not imported');
            expect(failed).toContain('Row 3 (Table): source_url is required');
            expect(failed).toContain('Row 2 (Chair): The slug is reserved');
        });

        it('imports nothing without an answer, with --check or when all is there already', async () => {
            api.checkItemImport.mockResolvedValue(checked(chair));

            expect(await run(importItemsCommand, '--file', file)).toBe(2);
            expect(failed).toContain('--yes');
            expect(await run(importItemsCommand, '--file', file, '--check')).toBe(0);
            importItemsCommand.setOptionValue('check', undefined);
            expect(await run(importItemsCommand, '--file', file, '--yes')).toBe(0);

            expect(api.importItems).not.toHaveBeenCalled();
        });

        it('shows the refused rows before the question', async () => {
            canAsk.mockReturnValue(true);
            prompt.mockResolvedValue({ proceed: false });
            api.checkItemImport.mockResolvedValue(checked(lamp, broken));

            expect(await run(importItemsCommand, '--file', file)).toBe(0);

            expect(printed).toContain('Row 3 (Table): source_url is required');
            expect(prompt.mock.calls[0][0][0].message).toBe('Import 1 row(s)?');
            expect(api.importItems).not.toHaveBeenCalled();
        });

        it('says that a slow import can still be running', async () => {
            api.checkItemImport.mockResolvedValue(checked(lamp));
            api.importItems.mockRejectedValue({ code: 'ECONNABORTED' });

            expect(await run(importItemsCommand, '--file', file, '--yes')).toBe(124);
            expect(failed).toContain('can still be running');
        });
    });
});
