import { isImportableWorkSlug, unusableWorkSlugWarning } from './importable-work-slug';

describe('isImportableWorkSlug', () => {
    it.each([
        'my-work',
        'awesome_python',
        'Recipes',
        'socket.io',
        '.github',
        '-starts-with-a-hyphen',
        'a',
    ])('accepts %p, a slug a Work can have today', (slug) => {
        expect(isImportableWorkSlug(slug)).toBe(true);
    });

    it.each([
        '',
        ' ',
        'my work',
        ' my-work',
        'garden/tools',
        '../outside',
        'garden\\tools',
        '.',
        '..',
        "nadia's-recipes",
        'café',
    ])('refuses %p, which cannot name a repository', (slug) => {
        expect(isImportableWorkSlug(slug)).toBe(false);
    });

    it.each([undefined, null, 42, { slug: 'my-work' }])(
        'refuses %p, which is not a text',
        (slug) => {
            expect(isImportableWorkSlug(slug)).toBe(false);
        },
    );
});

describe('unusableWorkSlugWarning', () => {
    it('names the Work and its slug, and says how to import it', () => {
        expect(unusableWorkSlugWarning("Nadia's Recipes", "nadia's recipes")).toBe(
            'The Work "Nadia\'s Recipes" was not imported: its slug "nadia\'s recipes" can\'t name ' +
                'its repositories. Change the slug in the file to letters, digits, dots, hyphens or ' +
                'underscores, then import the file again.',
        );
    });

    it('still reads as a sentence for a Work without a name', () => {
        expect(unusableWorkSlugWarning(undefined, '')).toMatch(
            /^A Work was not imported: its slug "" can't name its repositories\./,
        );
    });
});
