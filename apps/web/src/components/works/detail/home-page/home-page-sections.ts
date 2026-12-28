import { WORK_SITE_SECTIONS, type WorkSiteSection } from '@ever-works/contracts/api';

/** A card of the form: the name and description of the site, or one section of its pages. */
export type HomePagePart = 'site' | WorkSiteSection;

export const HOME_PAGE_PARTS: readonly HomePagePart[] = ['site', ...WORK_SITE_SECTIONS];

export type CopyFieldKind =
    | 'line'
    | 'paragraph'
    /** One text per line. */
    | 'lines'
    /** One text per paragraph, with a blank line between them. */
    | 'paragraphs'
    | 'icon'
    | 'flag'
    /** A label and a link; both empty means no button. */
    | 'button';

export interface CopyField {
    name: string;
    kind: CopyFieldKind;
    /** Its text under `homePage.fields`. */
    label: string;
    isRequired?: boolean;
    hasHelp?: boolean;
}

export interface CopyList {
    /** The key of the list in the section. */
    name: 'items' | 'plans' | 'values';
    /** What one entry is called, under `homePage.entries`. */
    entry: 'feature' | 'step' | 'testimonial' | 'plan' | 'question' | 'value';
    fields: readonly CopyField[];
}

export interface CopySection {
    fields: readonly CopyField[];
    list?: CopyList;
}

const line = (name: string, label: string = name): CopyField => ({ name, label, kind: 'line' });
const paragraph = (name: string, label: string = name): CopyField => ({
    name,
    label,
    kind: 'paragraph',
});
const button = (name: string, label: string): CopyField => ({ name, label, kind: 'button' });
const required = (field: CopyField): CopyField => ({ ...field, isRequired: true });
const withHelp = (field: CopyField): CopyField => ({ ...field, hasHelp: true });

const HEADING = [withHelp(line('eyebrow')), line('title'), paragraph('subtitle')];

export const HOME_PAGE_SECTIONS: Record<HomePagePart, CopySection> = {
    site: {
        fields: [
            required(line('name', 'siteName')),
            line('tagline'),
            withHelp(paragraph('description', 'siteDescription')),
            line('author', 'siteAuthor'),
        ],
    },
    hero: {
        fields: [
            withHelp(line('badge')),
            required(line('title', 'headline')),
            withHelp(line('highlight')),
            paragraph('subtitle'),
            required(button('primary', 'primaryButton')),
            withHelp(button('secondary', 'secondaryButton')),
        ],
    },
    features: {
        fields: HEADING,
        list: {
            name: 'items',
            entry: 'feature',
            fields: [
                required(line('title')),
                paragraph('description'),
                { name: 'icon', label: 'icon', kind: 'icon' },
            ],
        },
    },
    steps: {
        fields: HEADING,
        list: {
            name: 'items',
            entry: 'step',
            fields: [required(line('title')), paragraph('description')],
        },
    },
    testimonials: {
        fields: [withHelp(line('eyebrow')), line('title')],
        list: {
            name: 'items',
            entry: 'testimonial',
            fields: [required(paragraph('quote')), line('author', 'quoteAuthor'), line('role')],
        },
    },
    pricing: {
        fields: HEADING,
        list: {
            name: 'plans',
            entry: 'plan',
            fields: [
                required(line('name', 'planName')),
                required(line('price')),
                withHelp(line('period')),
                paragraph('description'),
                withHelp({ name: 'features', label: 'planFeatures', kind: 'lines' }),
                withHelp(button('cta', 'planButton')),
                { name: 'highlighted', label: 'highlighted', kind: 'flag' },
            ],
        },
    },
    faq: {
        fields: [line('title')],
        list: {
            name: 'items',
            entry: 'question',
            fields: [required(line('question')), required(paragraph('answer'))],
        },
    },
    finalCta: {
        fields: [
            line('title'),
            paragraph('subtitle'),
            required(button('primary', 'primaryButton')),
        ],
    },
    about: {
        fields: [
            withHelp(line('eyebrow')),
            required(line('title')),
            withHelp(required({ name: 'body', label: 'aboutText', kind: 'paragraphs' })),
        ],
        list: {
            name: 'values',
            entry: 'value',
            fields: [required(line('title')), paragraph('description')],
        },
    },
};
