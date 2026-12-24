import { findFreeSlug, type SlugHolder } from '../free-slug';
import { hashSlug, slugifyOrHash } from '../text.utils';

/** Gives names a slug one after the other, as creating them does. */
async function slugsOf(names: string[]): Promise<Array<string | null>> {
    const holders = new Map<string, SlugHolder>();
    const slugs: Array<string | null> = [];
    for (const name of names) {
        const slug = await findFreeSlug({
            name,
            slug: slugifyOrHash(name, 'agent'),
            prefix: 'agent',
            findHolder: async (candidate) => holders.get(candidate) ?? null,
        });
        if (slug !== null) {
            holders.set(slug, { id: slug, name });
        }
        slugs.push(slug);
    }
    return slugs;
}

describe('findFreeSlug', () => {
    it.each([
        ['Отчёт 2026', 'План 2026', '-2026'],
        ['新しい AI', '古い AI', '-ai'],
    ])('gives "%s" and "%s" a slug each', async (first, second, shared) => {
        expect(await slugsOf([first, second])).toEqual([shared, hashSlug(second, 'agent')]);
    });

    it.each([
        ['the same name', ['План 2026', 'План 2026']],
        ['the same name after another one', ['Отчёт 2026', 'План 2026', 'План 2026']],
        ['a name that differs in signs only', ['Reviewer', 'Reviewer!']],
    ])('gives none to %s', async (_case, names) => {
        const slugs = await slugsOf(names);

        expect(slugs.pop()).toBeNull();
        expect(slugs).not.toContain(null);
    });

    it('lets a row keep a slug it has', async () => {
        const row = { id: 'a1', name: 'Отчёт 2026' };
        const findHolder = async (slug: string) => (slug === '-2026' ? row : null);
        const wanted = { name: 'План 2026', slug: '-2026', prefix: 'agent', findHolder };

        expect(await findFreeSlug({ ...wanted, ownId: 'a1' })).toBe('-2026');
        expect(await findFreeSlug({ ...wanted, ownId: 'a2' })).toBe(hashSlug('План 2026', 'agent'));
    });
});
