import { isPublishedOnOwnSite, sitePathOf } from './site-path';

describe('sitePathOf', () => {
    it.each([
        ['blog', '/blog/spring-sale'],
        ['website', '/pages/spring-sale'],
        ['knowledge-base', '/pages/spring-sale'],
    ])('places an entry of a %s Work on its own site', (kind, path) => {
        expect(isPublishedOnOwnSite(kind)).toBe(true);
        expect(sitePathOf(kind, { slug: 'spring-sale', name: 'Spring sale' })).toBe(path);
    });

    it.each(['directory', 'awesome-repo', 'store', 'landing-page', 'default', undefined])(
        'has no path for an item of a %s Work',
        (kind) => {
            expect(isPublishedOnOwnSite(kind)).toBe(false);
            expect(sitePathOf(kind, { slug: 'atlas', name: 'Atlas' })).toBeUndefined();
        },
    );

    it('uses the slug the site is built with when the stored one is no file name', () => {
        expect(sitePathOf('blog', { slug: '-spring', name: 'Spring' })).toBe('/blog/spring');
    });
});
