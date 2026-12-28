import { buildSiteFooter } from './site-content.normalize';
import {
    changedParts,
    markSiteCopy,
    marksAfter,
    mergeKeptParts,
    namePartsForPeople,
    type SiteCopy,
} from './site-copy-marks';

const PROFILE = 'landing-page';

const generatedCopy = (name: string): SiteCopy => ({
    version: 1,
    kind: PROFILE,
    name,
    tagline: `${name} for small teams`,
    faq: { title: 'Questions', items: [{ question: 'Is it free?', answer: 'Yes.' }] },
    footer: buildSiteFooter(PROFILE, name),
});

describe('the marks of a generated copy', () => {
    const copy = generatedCopy('Kiln');
    const marks = markSiteCopy(copy);

    it('finds no change in a copy that says the same', () => {
        const [entry] = (copy.faq as { items: Record<string, string>[] }).items;
        const moved = {
            ...copy,
            kind: 'website',
            faq: {
                items: [{ answer: entry.answer, question: entry.question }],
                title: 'Questions',
            },
        };
        expect(changedParts(moved, marks)).toEqual([]);
    });

    it('finds a part that was changed, added or removed', () => {
        const { tagline: _removed, ...rest } = copy;
        const edited = { ...rest, faq: { title: 'Ask us', items: [] }, banner: 'Open on Sunday' };
        expect(changedParts(edited, marks).sort()).toEqual(['banner', 'faq', 'tagline']);
        expect(namePartsForPeople(['faq', 'banner'])).toEqual(['Questions and answers', 'banner']);
    });

    it('keeps these parts, writes the others and still knows them on the next run', () => {
        const { tagline: _removed, ...rest } = copy;
        const edited = { ...rest, faq: { title: 'Ask us', items: [] } };
        const kept = { copy: edited, parts: changedParts(edited, marks), marks };

        const next = mergeKeptParts(generatedCopy('Oven'), kept, PROFILE);

        expect(next).toEqual({
            version: 1,
            kind: PROFILE,
            name: 'Oven',
            faq: { title: 'Ask us', items: [] },
            footer: buildSiteFooter(PROFILE, 'Oven'),
        });
        expect(changedParts(next, marksAfter(next, kept)).sort()).toEqual(['faq', 'tagline']);
    });

    it('puts a changed name in the new footer', () => {
        const renamed = { ...copy, name: 'Kiln Studio' };
        const kept = { copy: renamed, parts: ['name'], marks };

        const next = mergeKeptParts(generatedCopy('Oven'), kept, PROFILE);

        expect(next.name).toBe('Kiln Studio');
        expect(next.footer).toEqual(buildSiteFooter(PROFILE, 'Kiln Studio'));
        expect(changedParts(next, marksAfter(next, kept))).toEqual(['name']);
    });
});
