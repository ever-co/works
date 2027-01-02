import type { ItemData } from '@ever-works/contracts';
import type { IDataConfig } from './data-repository';
import { keepSavedEntries, keepSavedSettings, savedItemSlugs } from './saved-meanwhile';

const item = (slug: string, more: Partial<ItemData> = {}) =>
    ({ name: slug, slug, description: `About ${slug}`, ...more }) as ItemData;

describe('what somebody saved while a generation was at work', () => {
    describe('keepSavedEntries', () => {
        const maps = { id: 'maps', name: 'Maps' };
        const coasts = { id: 'coasts', name: 'Coasts' };

        it('writes the list of the run when nobody saved', () => {
            const written = [{ id: 'maps', name: 'Maps', icon_svg: '<svg/>' }, coasts];

            expect(keepSavedEntries(written, [maps], [{ ...maps }])).toEqual(written);
        });

        it('keeps an entry added or renamed meanwhile, and leaves out a deleted one', () => {
            const seaMaps = { id: 'maps', name: 'Sea maps' };
            const tides = { id: 'tides', name: 'Tides' };

            const kept = keepSavedEntries([maps, coasts], [maps, coasts], [seaMaps, tides]);

            expect(kept).toEqual([seaMaps, tides]);
        });

        it.each([null, { maps: 'Maps' }])('reads a list broken by hand (%j) as empty', (broken) => {
            expect(keepSavedEntries([maps], broken as never, broken as never)).toEqual([maps]);
        });
    });

    describe('savedItemSlugs', () => {
        it('names the items added, edited and deleted meanwhile', () => {
            const before = [item('atlas'), item('globe'), item('ruler')];
            const now = [item('atlas', { markdown: '# Edited' }), item('compass'), item('ruler')];

            expect([...savedItemSlugs(before, now)].sort()).toEqual(['atlas', 'compass', 'globe']);
        });

        it('leaves out an item of which only the health check was renewed', () => {
            const health = { status: 'ok' } as unknown as ItemData['health'];

            expect(savedItemSlugs([item('atlas')], [item('atlas', { health })]).size).toBe(0);
        });
    });

    describe('keepSavedSettings', () => {
        const settings = (values: Record<string, unknown>) => values as IDataConfig;

        it('keeps a setting changed meanwhile, and leaves out one taken out', () => {
            const before = settings({ name: 'Field Notes', deployProvider: 'one', model: 'small' });
            const now = settings({ name: 'Coast Notes', model: 'small' });
            const written = settings({ ...before, model: 'large' });

            expect(keepSavedSettings(written, before, now)).toEqual({
                name: 'Coast Notes',
                model: 'large',
            });
        });

        it('writes the version and the metadata of the run', () => {
            const written = settings({ version: '0.1.2', metadata: { initial_prompt: 'Maps' } });

            expect(
                keepSavedSettings(
                    written,
                    settings({ version: '0.1.0' }),
                    settings({ version: '0.1.1', metadata: {} }),
                ),
            ).toEqual(written);
        });
    });
});
