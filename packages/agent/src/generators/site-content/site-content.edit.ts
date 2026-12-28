import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
    isSafeSiteHref,
    WORK_SITE_CONTENT_LIMITS,
    WORK_SITE_SECTIONS,
    type WorkSiteContent,
    type WorkSiteSection,
} from '@ever-works/contracts/api';
import type { SiteContentProfile } from './generation-profile';
import { defaultPlanCta, sectionsLeftOut } from './site-content.normalize';
import { SITE_CONTENT_VERSION } from './site-content.types';

/**
 * The home page copy as a person edits it: read from `site.yml`, which somebody may have changed by
 * hand, checked when it comes back, and written over the stored file without losing what the form
 * does not show (the menus, the footer, keys only the site's own template reads).
 */

export type StoredSiteCopy = Record<string, unknown>;

/** A part of the copy: its name, tagline, description and author, or one section. */
export type SiteContentPart = 'site' | WorkSiteSection;

const LIMITS = WORK_SITE_CONTENT_LIMITS;

/** Names the stored file, so that a save can tell whether it changed after it was read. */
export function siteContentVersion(source: string): string {
    return createHash('sha256').update(source).digest('hex');
}

/** The sent copy breaks a rule. `field` is its path, such as `pricing.plans.1.price`. */
export class InvalidSiteContentError extends Error {
    constructor(
        public readonly field: string,
        problem: string,
    ) {
        super(`The copy cannot be saved: ${field} ${problem}.`);
        this.name = InvalidSiteContentError.name;
    }
}

// ─── Reading what is stored ─────────────────────────────────────────────────

function asRecord(value: unknown): StoredSiteCopy | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    return value as StoredSiteCopy;
}

/** A stored text. YAML reads an unquoted price such as `29` as a number. */
function asText(value: unknown): string {
    if (typeof value === 'string') {
        return value;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
        return String(value);
    }
    return '';
}

/** A list of texts. One text is split into paragraphs at its blank lines. */
function asTexts(value: unknown): string[] {
    let texts: string[];
    if (Array.isArray(value)) {
        texts = value.map(asText);
    } else {
        texts = asText(value).split(/\n\s*\n/);
    }
    return texts.map((text) => text.trim()).filter(Boolean);
}

function withTexts(record: StoredSiteCopy, fields: readonly string[]): StoredSiteCopy {
    const texts = fields.map((field) => [field, asText(record[field])]);
    return { ...record, ...Object.fromEntries(texts) };
}

/** The entries of a list. One written as a plain line of text becomes an entry with that text. */
function asEntries(value: unknown, fields: readonly string[]): StoredSiteCopy[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const [mainField] = fields;
    const records = value.map((entry) => asRecord(entry) ?? { [mainField]: asText(entry) });
    return records
        .map((record) => withTexts(record, fields))
        .filter((record) => fields.some((field) => record[field] !== ''));
}

/** The stored button under `field`, or nothing when there is none. */
function buttonOf(record: StoredSiteCopy, field: string): StoredSiteCopy {
    const button = asRecord(record[field]);
    if (!button) {
        return {};
    }
    return { [field]: withTexts(button, ['label', 'href']) };
}

function readPlan(plan: StoredSiteCopy): StoredSiteCopy {
    return {
        ...withTexts(plan, ['name', 'price', 'period', 'description']),
        features: asTexts(plan.features),
        highlighted: plan.highlighted === true,
        ...buttonOf(plan, 'cta'),
    };
}

// ─── Checking what is sent ──────────────────────────────────────────────────

const line = () => z.string().trim().max(LIMITS.line);
const requiredLine = () => line().min(1);
const optionalLine = () => line().nullish();
const paragraph = () => z.string().trim().max(LIMITS.paragraph);
const requiredParagraph = () => paragraph().min(1);

/** Entries keep the keys they came with: only the site's own template may know what they mean. */
const entries = <T extends z.ZodRawShape>(shape: T) =>
    z.array(z.looseObject(shape)).max(LIMITS.entries);

const button = () =>
    z.looseObject({
        label: requiredLine(),
        href: z
            .string()
            .trim()
            .min(1)
            .max(LIMITS.address)
            .refine(isSafeSiteHref, 'must be a page of the site or start with https://'),
    });

function describeLimit(issue: z.core.$ZodIssueTooBig): string {
    if (issue.origin === 'array') {
        return `must have at most ${issue.maximum} entries`;
    }
    return `must have at most ${issue.maximum} characters`;
}

function describeIssue(issue: z.core.$ZodIssue): string {
    switch (issue.code) {
        case 'custom':
            return issue.message;
        case 'too_small':
            return 'must not be empty';
        case 'too_big':
            return describeLimit(issue);
        default:
            return 'is missing or has the wrong type';
    }
}

function check<S extends z.ZodType>(schema: S, sent: unknown, path: readonly string[]): z.infer<S> {
    const parsed = schema.safeParse(sent);
    if (parsed.success) {
        return parsed.data;
    }
    const [issue] = parsed.error.issues;
    const field = [...path, ...issue.path].join('.');
    throw new InvalidSiteContentError(field || 'content', describeIssue(issue));
}

// ─── The sections ───────────────────────────────────────────────────────────

/** What a section changes in the stored one. A key that is `undefined` goes. */
type SectionChange = Record<string, unknown>;

interface EditableSection {
    read: (stored: StoredSiteCopy) => StoredSiteCopy;
    /** The checked section as a change of the stored one. */
    change: (sent: unknown, name: string, kind: SiteContentProfile) => SectionChange;
}

function editableSection<S extends z.ZodType<Record<string, unknown>>>(section: {
    read: EditableSection['read'];
    schema: S;
    change?: (edited: z.infer<S>, kind: SiteContentProfile) => SectionChange;
}): EditableSection {
    return {
        read: section.read,
        change: (sent, name, kind) => {
            const edited = check(section.schema, sent, [name]);
            if (!section.change) {
                return edited;
            }
            return section.change(edited, kind);
        },
    };
}

function withoutUndefined(record: SectionChange): StoredSiteCopy {
    return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

/** The record with these optional keys gone when the person emptied them. */
function withoutEmptied(record: SectionChange, fields: readonly string[]): SectionChange {
    const changed = { ...record };
    for (const field of fields) {
        const isEmptied = field in changed && !changed[field];
        if (isEmptied) {
            changed[field] = undefined;
        }
    }
    return changed;
}

/** A section keeps its first button: the site's layout has a place for it. */
function withKeptPrimary(record: SectionChange): SectionChange {
    const { primary, ...rest } = record;
    if (!primary) {
        return rest;
    }
    return record;
}

const HEADING = ['eyebrow', 'title', 'subtitle'] as const;
const headingSchema = { eyebrow: line(), title: line(), subtitle: paragraph() };

const SECTIONS: Record<WorkSiteSection, EditableSection> = {
    hero: editableSection({
        read: (hero) => ({
            ...withTexts(hero, ['badge', 'title', 'highlight', 'subtitle']),
            ...buttonOf(hero, 'primary'),
            ...buttonOf(hero, 'secondary'),
        }),
        schema: z.object({
            badge: optionalLine(),
            title: requiredLine(),
            highlight: line(),
            subtitle: paragraph(),
            primary: button().nullish(),
            secondary: button().nullish(),
        }),
        change: (hero) => withKeptPrimary(withoutEmptied(hero, ['badge', 'secondary'])),
    }),
    features: editableSection({
        read: (features) => ({
            ...withTexts(features, HEADING),
            items: asEntries(features.items, ['title', 'description', 'icon']),
        }),
        schema: z.object({
            ...headingSchema,
            items: entries({
                icon: optionalLine(),
                title: requiredLine(),
                description: paragraph(),
            }),
        }),
        change: (features) => ({
            ...features,
            items: features.items.map((item) => withoutUndefined(withoutEmptied(item, ['icon']))),
        }),
    }),
    steps: editableSection({
        read: (steps) => ({
            ...withTexts(steps, HEADING),
            items: asEntries(steps.items, ['title', 'description']),
        }),
        schema: z.object({
            ...headingSchema,
            items: entries({ title: requiredLine(), description: paragraph() }),
        }),
    }),
    testimonials: editableSection({
        read: (testimonials) => ({
            ...withTexts(testimonials, ['eyebrow', 'title']),
            items: asEntries(testimonials.items, ['quote', 'author', 'role']),
        }),
        schema: z.object({
            eyebrow: line(),
            title: line(),
            items: entries({ quote: requiredParagraph(), author: line(), role: line() }),
        }),
    }),
    pricing: editableSection({
        read: (pricing) => ({
            ...withTexts(pricing, HEADING),
            plans: asEntries(pricing.plans, ['name', 'price', 'description']).map(readPlan),
        }),
        schema: z.object({
            ...headingSchema,
            plans: entries({
                name: requiredLine(),
                price: requiredLine(),
                period: optionalLine(),
                description: paragraph(),
                features: z.array(requiredLine()).max(LIMITS.entries),
                cta: button().nullish(),
                highlighted: z.boolean().optional(),
            }),
        }),
        change: (pricing, kind) => ({
            ...pricing,
            plans: pricing.plans.map((plan) => {
                const stored = withoutEmptied(plan, ['period', 'highlighted']);
                const cta = plan.cta ?? defaultPlanCta(kind, plan.price);
                return withoutUndefined({ ...stored, cta });
            }),
        }),
    }),
    faq: editableSection({
        read: (faq) => ({
            ...withTexts(faq, ['title']),
            items: asEntries(faq.items, ['question', 'answer']),
        }),
        schema: z.object({
            title: line(),
            items: entries({ question: requiredLine(), answer: requiredParagraph() }),
        }),
    }),
    finalCta: editableSection({
        read: (finalCta) => ({
            ...withTexts(finalCta, ['title', 'subtitle']),
            ...buttonOf(finalCta, 'primary'),
        }),
        schema: z.object({ title: line(), subtitle: paragraph(), primary: button().nullish() }),
        change: withKeptPrimary,
    }),
    about: editableSection({
        read: (about) => ({
            ...withTexts(about, ['eyebrow', 'title']),
            body: asTexts(about.body),
            values: asEntries(about.values, ['title', 'description']),
        }),
        schema: z.object({
            eyebrow: optionalLine(),
            title: requiredLine(),
            body: z.array(requiredParagraph()).min(1).max(LIMITS.entries),
            values: entries({ title: requiredLine(), description: paragraph() }).optional(),
        }),
        change: (about) => {
            const change = withoutEmptied(about, ['eyebrow']);
            const hasNoValues = about.values?.length === 0;
            if (hasNoValues) {
                change.values = undefined;
            }
            return change;
        },
    }),
};

/** The sections a person can edit on a site of this kind. */
function editableSectionsOf(kind: SiteContentProfile): WorkSiteSection[] {
    const leftOut: readonly string[] = sectionsLeftOut(kind);
    return WORK_SITE_SECTIONS.filter((section) => !leftOut.includes(section));
}

const IDENTITY = ['name', 'tagline', 'description', 'author'] as const;

const identitySchema = z.object({
    name: requiredLine(),
    tagline: line(),
    description: paragraph(),
    author: line(),
});

function identityOf(record: StoredSiteCopy): StoredSiteCopy {
    return Object.fromEntries(IDENTITY.map((field) => [field, asText(record[field])]));
}

/** The stored copy in the shape a form can show, with the sections the stored copy has. */
export function readEditableSiteContent(
    stored: StoredSiteCopy,
    kind: SiteContentProfile,
): WorkSiteContent {
    const content = identityOf(stored);
    for (const name of editableSectionsOf(kind)) {
        const section = asRecord(stored[name]);
        if (section) {
            content[name] = SECTIONS[name].read(section);
        }
    }
    return content as unknown as WorkSiteContent;
}

// ─── Writing what is sent over what is stored ───────────────────────────────

/** The footer names the site twice; a site that gets another name gets it there too. */
function renamedFooter(footer: StoredSiteCopy, before: string, after: string): StoredSiteCopy {
    const renamed = { ...footer };
    if (typeof footer.legal === 'string') {
        renamed.legal = footer.legal.split(before).join(after);
    }
    if (Array.isArray(footer.columns)) {
        renamed.columns = footer.columns.map((column) => {
            const record = asRecord(column);
            if (record?.title !== before) {
                return column;
            }
            return { ...record, title: after };
        });
    }
    return renamed;
}

function changedIdentity(stored: StoredSiteCopy, sent: StoredSiteCopy): StoredSiteCopy {
    const { name, tagline, description, author } = check(identitySchema, sent, []);
    const changed: StoredSiteCopy = {
        name,
        tagline,
        description,
        author: author || `The ${name} team`,
    };
    const before = asText(stored.name);
    const footer = asRecord(stored.footer);
    const isRenamed = before !== '' && before !== name;
    if (footer && isRenamed) {
        changed.footer = renamedFooter(footer, before, name);
    }
    return changed;
}

export interface SiteContentEdit {
    /** The file to write. */
    next: StoredSiteCopy;
    /** The parts that say something else than the stored copy. */
    changed: SiteContentPart[];
}

/**
 * The stored copy with the sent one over it. Only the parts that differ from the stored copy are
 * checked and written, so a section somebody wrote by hand in a way the form would not save stays
 * as it is until a person edits that section. A section that is not sent stays too, and so does one
 * that says the same again once it is checked: a blank at the end of a text, or an emptied button
 * that gets its usual text back.
 */
export function editSiteContent(
    stored: StoredSiteCopy,
    sent: unknown,
    kind: SiteContentProfile,
): SiteContentEdit {
    const content = asRecord(sent);
    if (!content) {
        throw new InvalidSiteContentError('content', 'is missing or has the wrong type');
    }
    const before = readEditableSiteContent(stored, kind) as unknown as StoredSiteCopy;
    const changed: SiteContentPart[] = [];
    let next: StoredSiteCopy = {
        ...stored,
        version: stored.version ?? SITE_CONTENT_VERSION,
        kind,
    };

    const identity = identityOf(stored);
    const sentIdentity = Object.fromEntries(IDENTITY.map((field) => [field, content[field]]));
    if (!isDeepStrictEqual(sentIdentity, identity)) {
        const rewritten = { ...next, ...changedIdentity(stored, sentIdentity) };
        if (!isDeepStrictEqual(identityOf(rewritten), identity)) {
            changed.push('site');
            next = rewritten;
        }
    }
    for (const name of editableSectionsOf(kind)) {
        const isSent = content[name] !== undefined;
        const isSame = isDeepStrictEqual(content[name], before[name]);
        if (!isSent || isSame) {
            continue;
        }
        const change = SECTIONS[name].change(content[name], name, kind);
        const section = withoutUndefined({ ...asRecord(stored[name]), ...change });
        if (!isDeepStrictEqual(SECTIONS[name].read(section), before[name])) {
            changed.push(name);
            next[name] = section;
        }
    }
    return { next, changed };
}
