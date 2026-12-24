import { findFreeSlug, type NamedEntry } from '../free-slug';
import { hashSlug } from '../text.utils';

/** Asks for a slug where each of these slugs belongs to a name. */
function slugAmong(taken: Record<string, string>, name: string, ownSlug?: string) {
    const entryOf = (slug: string): NamedEntry | null => {
        if (!(slug in taken)) {
            return null;
        }
        return { id: slug, name: taken[slug] };
    };
    return findFreeSlug({
        name,
        slug: '-2026',
        prefix: 'agent',
        ownId: ownSlug,
        findEntries: async () => Object.keys(taken).flatMap((slug) => entryOf(slug) ?? []),
        findHolder: async (slug) => entryOf(slug),
    });
}

describe('findFreeSlug', () => {
    const planSlug = hashSlug('План 2026', 'agent');

    it('gives the slug of the name while nobody has it', async () => {
        expect(await slugAmong({}, 'План 2026')).toBe('-2026');
    });

    it('gives a slug of its own to another name', async () => {
        expect(await slugAmong({ '-2026': 'Отчёт 2026' }, 'План 2026')).toBe(planSlug);
    });

    it('gives none to a name that is there, whatever its slug', async () => {
        expect(await slugAmong({ '-2026': 'План 2026' }, 'План 2026')).toBeNull();
        expect(await slugAmong({ [planSlug]: 'План 2026' }, 'план  2026!')).toBeNull();
    });

    it('lets an entry keep the slug it has', async () => {
        const taken = { '-2026': 'Отчёт 2026' };

        expect(await slugAmong(taken, 'План 2026', '-2026')).toBe('-2026');
    });
});
