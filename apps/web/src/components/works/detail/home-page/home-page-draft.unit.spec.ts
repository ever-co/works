import { describe, expect, it } from 'vitest';
import type { WorkSiteContent } from '@ever-works/contracts/api';
import {
    changedParts,
    changedText,
    findProblems,
    newEntry,
    toContent,
    toDraft,
} from './home-page-draft';

const STORED: WorkSiteContent = {
    name: 'Harbor Coffee',
    tagline: 'Roasted by the sea',
    description: 'Small batches',
    author: 'The Harbor Coffee team',
    hero: {
        title: 'Fresh coffee ',
        highlight: 'every week',
        subtitle: 'Delivered',
        primary: { label: 'Get started', href: '/contact' },
    },
    pricing: {
        eyebrow: '',
        title: 'Plans',
        subtitle: '',
        plans: [
            { name: 'Solo', price: '$9', description: '', features: ['One bag', 'Free delivery'] },
        ],
    },
    about: { title: 'About us', body: ['We roast.', 'We ship.'] },
};

describe('the home page draft', () => {
    it('sends the copy back as it was read when nothing was typed', () => {
        const draft = toDraft(STORED);
        expect(changedParts(STORED, draft)).toEqual([]);
        expect(toContent(STORED, draft)).toEqual(STORED);
    });

    it('sends a new price and a new plan, and leaves the other sections alone', () => {
        const draft = toDraft(STORED);
        const [solo] = draft.pricing!.entries;
        solo.values = { ...solo.values, price: '$12', features: 'One bag\n\n Free delivery \nMug' };
        draft.pricing!.entries.push(newEntry({ name: 'Team', price: '$40' }));

        expect(changedParts(STORED, draft)).toEqual(['pricing']);
        const content = toContent(STORED, draft);
        expect(content.hero).toBe(STORED.hero);
        expect(content.pricing!.plans[0]).toMatchObject({
            price: '$12',
            features: ['One bag', 'Free delivery', 'Mug'],
            cta: null,
        });
        expect(content.pricing!.plans[1]).toMatchObject({ name: 'Team', features: [] });
    });

    it('keeps paragraphs apart at an empty line', () => {
        const draft = toDraft(STORED);
        expect(draft.about!.values.body).toBe('We roast.\n\nWe ship.');
        draft.about!.values.body = 'We roast\nby hand.\n\n\nWe ship.';
        expect(toContent(STORED, draft).about!.body).toEqual(['We roast\nby hand.', 'We ship.']);
    });

    it('names a missing headline, half a button and a link that runs a script', () => {
        const draft = toDraft(STORED);
        draft.hero!.values = {
            ...draft.hero!.values,
            title: ' ',
            primary: { label: 'Get started', href: '' },
            secondary: { label: 'More', href: 'javascript:alert(1)' },
        };
        expect(findProblems(draft, changedParts(STORED, draft))).toEqual({
            'hero.title': 'required',
            'hero.primary': 'buttonIncomplete',
            'hero.secondary': 'unsafeLink',
        });
    });

    it('gives the changed cards as text to keep', () => {
        const draft = toDraft(STORED);
        draft.hero!.values.title = 'Better coffee';
        const text = changedText(draft, ['hero'], (part) => `[${part}]`);
        expect(text).toBe('[hero]\n\nBetter coffee\nevery week\nDelivered\nGet started /contact');
    });
});
