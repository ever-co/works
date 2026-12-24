import { Logger } from '@nestjs/common';
import { inTurnOnSharedCheckout, type SharedCheckout } from './shared-checkout.utils';

const DATA: SharedCheckout = { providerId: 'github', owner: 'acme', repo: 'field-notes-data' };
const WEBSITE: SharedCheckout = { providerId: 'github', owner: 'acme', repo: 'field-notes' };

/** A promise the test opens by hand. */
function gate() {
    let open: () => void = () => undefined;
    const passed = new Promise<void>((resolve) => {
        open = resolve;
    });
    return { open: () => open(), passed };
}

function settle(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A task that takes `ms` and writes down when it starts and ends. */
function timedTask(steps: string[], name: string, ms: number) {
    return async () => {
        steps.push(`${name} starts`);
        await delay(ms);
        steps.push(`${name} ends`);
    };
}

function oneAfterTheOther(names: string[]): string[] {
    return names.flatMap((name) => [`${name} starts`, `${name} ends`]);
}

describe('inTurnOnSharedCheckout', () => {
    it('starts a task on a copy only when the one before it on that copy has finished', async () => {
        const steps: string[] = [];
        const firstMayEnd = gate();

        const first = inTurnOnSharedCheckout(DATA, async () => {
            steps.push('first starts');
            await firstMayEnd.passed;
            steps.push('first ends');
            return 'first';
        });
        const second = inTurnOnSharedCheckout(DATA, async () => {
            steps.push('second starts');
            return 'second';
        });
        await settle();
        expect(steps).toEqual(['first starts']);

        firstMayEnd.open();

        await expect(first).resolves.toBe('first');
        await expect(second).resolves.toBe('second');
        expect(steps).toEqual(['first starts', 'first ends', 'second starts']);
    });

    it('starts the next task on a copy when the one before failed, and answers each its own outcome', async () => {
        const first = inTurnOnSharedCheckout(DATA, async () => {
            throw new Error('push refused');
        });
        const second = inTurnOnSharedCheckout(DATA, async () => 'published');

        await expect(first).rejects.toThrow('push refused');
        await expect(second).resolves.toBe('published');
    });

    it('runs tasks on different copies at the same time', async () => {
        const dataMayEnd = gate();
        let websiteRan = false;

        const data = inTurnOnSharedCheckout(DATA, () => dataMayEnd.passed);
        const website = inTurnOnSharedCheckout(WEBSITE, async () => {
            websiteRan = true;
        });
        await website;

        expect(websiteRan).toBe(true);
        dataMayEnd.open();
        await data;
    });

    it('starts the next task when the one before is still running after the longest wait', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const stuck = gate();
        const steps: string[] = [];

        const first = inTurnOnSharedCheckout(
            DATA,
            async () => {
                await stuck.passed;
                steps.push('stuck push ends');
            },
            20,
        );
        const second = inTurnOnSharedCheckout(
            DATA,
            async () => {
                steps.push('next edit');
            },
            20,
        );
        await second;

        expect(steps).toEqual(['next edit']);
        stuck.open();
        await first;
        expect(steps).toEqual(['next edit', 'stuck push ends']);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('acme/field-notes-data'));
        warn.mockRestore();
    });

    it('keeps the order of the tasks given while one runs', async () => {
        const steps: string[] = [];
        const firstMayEnd = gate();

        const tasks = [
            inTurnOnSharedCheckout(DATA, async () => {
                await firstMayEnd.passed;
                steps.push('Atlas');
            }),
            inTurnOnSharedCheckout(DATA, async () => {
                steps.push('Compass');
            }),
            inTurnOnSharedCheckout(DATA, async () => {
                steps.push('Globe');
            }),
        ];
        firstMayEnd.open();
        await Promise.all(tasks);

        expect(steps).toEqual(['Atlas', 'Compass', 'Globe']);
    });

    describe('with the clock in the hands of the test', () => {
        beforeEach(() => {
            jest.useFakeTimers();
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it('runs tasks given together one after the other, also once the queue has waited longer than the longest wait', async () => {
            const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
            const steps: string[] = [];
            const names = Array.from({ length: 10 }, (_, index) => `edit ${index + 1}`);

            const edits = Promise.all(
                names.map((name) => inTurnOnSharedCheckout(DATA, timedTask(steps, name, 30), 100)),
            );
            await jest.advanceTimersByTimeAsync(10 * 30);
            await edits;

            expect(steps).toEqual(oneAfterTheOther(names));
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it('starts the tasks waiting behind a stuck one one after the other', async () => {
            const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
            const stuck = gate();
            const steps: string[] = [];
            const names = ['edit 1', 'edit 2', 'edit 3', 'edit 4'];

            const first = inTurnOnSharedCheckout(DATA, () => stuck.passed, 60);
            const edits = Promise.all(
                names.map((name) => inTurnOnSharedCheckout(DATA, timedTask(steps, name, 10), 60)),
            );
            await jest.advanceTimersByTimeAsync(60 + 4 * 10);
            await edits;

            expect(steps).toEqual(oneAfterTheOther(names));
            expect(warn).toHaveBeenCalledTimes(1);
            stuck.open();
            await first;
            warn.mockRestore();
        });
    });
});
