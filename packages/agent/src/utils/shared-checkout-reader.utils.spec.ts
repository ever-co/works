import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { holdTurn } from './__tests__/hold-turn.fixture';
import { readForPage, readInTurn, type CopyReading } from './shared-checkout-reader.utils';

const CHECKOUT = { providerId: 'github', owner: 'acme', repo: 'field-notes-data' };
const SHORT_WAIT_MS = 50;

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('readers of a shared copy', () => {
    let dir: string;
    let git: { cloneOrPull: jest.Mock; getLocalDir: jest.Mock };

    beforeEach(() => {
        dir = mkdtempSync(path.join(tmpdir(), 'ew-shared-reader-'));
        git = {
            cloneOrPull: jest.fn(async () => dir),
            getLocalDir: jest.fn(async () => dir),
        };
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function checkOut() {
        mkdirSync(path.join(dir, '.git'));
        writeFileSync(path.join(dir, '.git', 'index'), '');
    }

    function reading<T>(read: CopyReading<T>['read'], userId = 'paula'): CopyReading<T> {
        return {
            git,
            copy: { owner: CHECKOUT.owner, repo: CHECKOUT.repo },
            options: { userId, providerId: CHECKOUT.providerId },
            read,
        };
    }

    const wasUpToDate = async (_dir: string, isUpToDate: boolean) => isUpToDate;

    it.each([
        ['a task', readInTurn],
        ['a page', readForPage],
    ])('has %s pull once the save before it is done', async (_name, readCopy) => {
        const save = holdTurn(CHECKOUT);
        const read = readCopy(reading(wasUpToDate));
        await delay(SHORT_WAIT_MS);
        expect(git.cloneOrPull).not.toHaveBeenCalled();

        await save.release();

        await expect(read).resolves.toBe(true);
        expect(git.cloneOrPull).toHaveBeenCalledTimes(1);
    });

    it('has the next save wait until a page has read', async () => {
        const steps: string[] = [];
        const read = readForPage(
            reading(async () => {
                await delay(SHORT_WAIT_MS);
                steps.push('page read');
            }),
        );
        await delay(0);
        const save = holdTurn(CHECKOUT);
        await save.release();
        steps.push('saved');
        await read;

        expect(steps).toEqual(['page read', 'saved']);
    });

    it('pulls once for the requests of a page, and again for somebody with other access', async () => {
        const save = holdTurn(CHECKOUT);
        const reads = [
            readForPage(reading(wasUpToDate)),
            readForPage(reading(wasUpToDate)),
            readForPage(reading(wasUpToDate, 'marie')),
        ];
        await save.release();

        await expect(Promise.all(reads)).resolves.toEqual([true, true, true]);
        expect(git.cloneOrPull).toHaveBeenCalledTimes(2);
    });

    it('tells a page why the pull failed, and only the request that fails that its reading did', async () => {
        git.cloneOrPull.mockRejectedValueOnce(new Error('no access'));
        await expect(readForPage(reading(wasUpToDate))).rejects.toThrow('no access');

        const failing = readForPage(reading(() => Promise.reject(new Error('not a list'))));
        const other = readForPage(reading(wasUpToDate));
        await expect(failing).rejects.toThrow('not a list');
        await expect(other).resolves.toBe(true);
    });

    it('shows a page the copy as it is, without a pull, when a run writes for too long', async () => {
        checkOut();
        const run = holdTurn(CHECKOUT);

        await expect(readForPage(reading(wasUpToDate), SHORT_WAIT_MS)).resolves.toBe(false);

        await run.release();
        await delay(SHORT_WAIT_MS);
        expect(git.cloneOrPull).not.toHaveBeenCalled();
    });

    it('keeps the place of a page, and its shared pull, when there is no copy to show yet', async () => {
        const steps: string[] = [];
        const run = holdTurn(CHECKOUT);
        const note = async () => {
            steps.push('page read');
        };
        const reads = [
            readForPage(reading(note), SHORT_WAIT_MS),
            readForPage(reading(note), SHORT_WAIT_MS),
        ];
        const laterSave = holdTurn(CHECKOUT);
        await delay(3 * SHORT_WAIT_MS);
        expect(git.cloneOrPull).not.toHaveBeenCalled();

        await run.release();
        await laterSave.release();
        steps.push('saved');
        await Promise.all(reads);

        expect(steps).toEqual(['page read', 'page read', 'saved']);
        expect(git.cloneOrPull).toHaveBeenCalledTimes(1);
    });
});
