import { isSafeSiteHref, type WorkSiteContent } from '@ever-works/contracts/api';
import { blogSiteCopy } from './__tests__/fixtures';
import {
    editSiteContent,
    InvalidSiteContentError,
    readEditableSiteContent,
    type StoredSiteCopy,
} from './site-content.edit';
import { buildSiteContent } from './site-content.normalize';

function storedCopy(kind: 'landing-page' | 'knowledge-base' = 'landing-page'): StoredSiteCopy {
    const content = buildSiteContent(kind, blogSiteCopy(), 'Rooted', 2026);
    return JSON.parse(JSON.stringify(content));
}

/** What a client sends back after it changed the copy it read. */
function sentCopy(
    stored: StoredSiteCopy,
    change: (content: WorkSiteContent) => void,
): WorkSiteContent {
    const content = JSON.parse(
        JSON.stringify(readEditableSiteContent(stored, 'landing-page')),
    ) as WorkSiteContent;
    change(content);
    return content;
}

describe('editSiteContent', () => {
    it('writes a new headline and a new price, and nothing else', () => {
        const stored = storedCopy();
        const sent = sentCopy(stored, (content) => {
            content.hero!.title = 'Fresh herbs in';
            content.pricing!.plans[1].price = '$5';
        });

        const { next, changed } = editSiteContent(stored, sent, 'landing-page');

        expect(changed).toEqual(['hero', 'pricing']);
        expect(next).toEqual({
            ...stored,
            hero: { ...(stored.hero as object), title: 'Fresh herbs in' },
            pricing: {
                ...(stored.pricing as object),
                plans: [
                    (stored.pricing as { plans: object[] }).plans[0],
                    { ...(stored.pricing as { plans: object[] }).plans[1], price: '$5' },
                ],
            },
        });
    });

    it('says nothing changed when the copy comes back as it was read', () => {
        const stored = storedCopy();
        const { changed } = editSiteContent(
            stored,
            sentCopy(stored, () => undefined),
            'landing-page',
        );
        expect(changed).toEqual([]);
    });

    it('says nothing changed when what was sent comes down to the stored copy', () => {
        const stored = storedCopy();
        stored.author = 'The Rooted team';
        const sent = sentCopy(stored, (content) => {
            content.author = '';
            content.hero!.title = `${content.hero!.title} `;
            content.pricing!.plans[0].cta = null;
        });

        const { next, changed } = editSiteContent(stored, sent, 'landing-page');

        expect(changed).toEqual([]);
        expect(next).toEqual(stored);
    });

    it('keeps keys it does not know, on the file, in a section and on an entry that moved', () => {
        const stored = storedCopy();
        stored.theme = 'dark';
        (stored.hero as StoredSiteCopy).video = '/intro.mp4';
        (stored.faq as { items: StoredSiteCopy[] }).items = [
            { question: 'First?', answer: 'Yes.', anchor: 'first' },
            { question: 'Second?', answer: 'No.', anchor: 'second' },
        ];
        const sent = sentCopy(stored, (content) => {
            content.hero!.badge = '';
            content.faq!.items.reverse();
        });

        const { next } = editSiteContent(stored, sent, 'landing-page');

        expect(next.theme).toBe('dark');
        expect(next.hero).toMatchObject({ video: '/intro.mp4' });
        expect(next.hero).not.toHaveProperty('badge');
        expect(next.faq).toMatchObject({
            items: [
                { question: 'Second?', anchor: 'second' },
                { question: 'First?', anchor: 'first' },
            ],
        });
    });

    it('leaves a section written by hand alone until that section is edited', () => {
        const stored = storedCopy();
        stored.pricing = { plans: [{ name: 'Solo', price: 29 }] };
        const headline = sentCopy(stored, (content) => {
            content.hero!.title = 'Fresh herbs in';
        });
        expect(headline.pricing!.plans[0].price).toBe('29');
        expect(editSiteContent(stored, headline, 'landing-page').next.pricing).toEqual({
            plans: [{ name: 'Solo', price: 29 }],
        });
    });

    it('gives a new plan the button of the kind', () => {
        const stored = storedCopy();
        const sent = sentCopy(stored, (content) => {
            content.pricing!.plans.push({
                name: 'Team',
                price: '$20',
                description: '',
                features: ['Five seats'],
            });
        });
        const { next } = editSiteContent(stored, sent, 'landing-page');
        expect((next.pricing as { plans: object[] }).plans[2]).toMatchObject({
            cta: { label: 'Contact us', href: '/contact' },
        });
    });

    it('names a renamed site in its footer too', () => {
        const stored = storedCopy();
        const sent = sentCopy(stored, (content) => {
            content.name = 'Potted';
        });
        const { next } = editSiteContent(stored, sent, 'landing-page');
        expect(next.footer).toMatchObject({ legal: '© 2026 Potted. All rights reserved.' });
        expect(JSON.stringify(next.footer)).not.toContain('Rooted');
    });

    it('refuses an empty headline and a link that runs a script, and names the field', () => {
        const stored = storedCopy();
        const noHeadline = sentCopy(stored, (content) => {
            content.hero!.title = '  ';
        });
        const script = sentCopy(stored, (content) => {
            content.pricing!.plans[0].cta = { label: 'Buy', href: 'java\nscript:alert(1)' };
        });

        expect(() => editSiteContent(stored, noHeadline, 'landing-page')).toThrow(
            new InvalidSiteContentError('hero.title', 'must not be empty'),
        );
        expect(() => editSiteContent(stored, script, 'landing-page')).toThrow(
            /pricing\.plans\.0\.cta\.href must be a page of the site/,
        );
        expect(isSafeSiteHref('/contact')).toBe(true);
        expect(isSafeSiteHref('mailto:ben@example.com')).toBe(true);
    });

    it('offers no plans and testimonials on a knowledge base', () => {
        const content = readEditableSiteContent(storedCopy('knowledge-base'), 'knowledge-base');
        expect(content).not.toHaveProperty('pricing');
        expect(content).not.toHaveProperty('testimonials');
        expect(content).toHaveProperty('faq');
    });
});
