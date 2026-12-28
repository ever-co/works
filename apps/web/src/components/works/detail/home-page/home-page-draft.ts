import { isSafeSiteHref, type WorkSiteContent, type WorkSiteLink } from '@ever-works/contracts/api';
import {
    HOME_PAGE_PARTS,
    HOME_PAGE_SECTIONS,
    type CopyField,
    type CopySection,
    type HomePagePart,
} from './home-page-sections';

/** The values of a card or an entry. Keys the form does not show travel along. */
export type CopyValues = Record<string, unknown>;

export interface DraftEntry {
    /** Stays with the entry while it moves, so that the focus moves with it. */
    key: number;
    values: CopyValues;
}

export interface DraftSection {
    values: CopyValues;
    entries: DraftEntry[];
}

/** The copy as the form holds it: lists of texts are one text, and every entry has a key. */
export type HomePageDraft = Partial<Record<HomePagePart, DraftSection>>;

export type CopyProblem = 'required' | 'buttonIncomplete' | 'unsafeLink';

/** What is wrong, by the path of the field, such as `pricing.plans.1.price`. */
export type CopyProblems = Record<string, CopyProblem>;

let lastKey = 0;

export function newEntry(values: CopyValues): DraftEntry {
    lastKey += 1;
    return { key: lastKey, values };
}

export function textOf(value: unknown): string {
    if (typeof value === 'string') {
        return value;
    }
    return '';
}

export function buttonOf(value: unknown): WorkSiteLink {
    const button = (value ?? {}) as Partial<WorkSiteLink>;
    return { ...button, label: textOf(button.label), href: textOf(button.href) };
}

const SEPARATORS = {
    lines: { joinedBy: '\n', splitAt: /\n/ },
    paragraphs: { joinedBy: '\n\n', splitAt: /\n\s*\n/ },
} as const;

function toDraftValues(stored: CopyValues, fields: readonly CopyField[]): CopyValues {
    const values = { ...stored };
    for (const { name, kind } of fields) {
        const isListOfTexts = kind === 'lines' || kind === 'paragraphs';
        if (isListOfTexts) {
            const texts = (stored[name] ?? []) as string[];
            values[name] = texts.join(SEPARATORS[kind].joinedBy);
        }
    }
    return values;
}

function toStoredValue(value: unknown, kind: CopyField['kind']): unknown {
    switch (kind) {
        case 'flag':
            return value === true;
        case 'button': {
            const { label, href, ...rest } = buttonOf(value);
            const trimmed = { ...rest, label: label.trim(), href: href.trim() };
            const isEmpty = trimmed.label === '' && trimmed.href === '';
            if (isEmpty) {
                return null;
            }
            return trimmed;
        }
        case 'lines':
        case 'paragraphs':
            return textOf(value)
                .split(SEPARATORS[kind].splitAt)
                .map((text) => text.trim())
                .filter(Boolean);
        default:
            return textOf(value).trim();
    }
}

function toStoredValues(values: CopyValues, fields: readonly CopyField[]): CopyValues {
    const stored = { ...values };
    for (const { name, kind } of fields) {
        stored[name] = toStoredValue(values[name], kind);
    }
    return stored;
}

function toStoredSection(section: DraftSection, { fields, list }: CopySection): CopyValues {
    const stored = toStoredValues(section.values, fields);
    if (list) {
        stored[list.name] = section.entries.map((entry) =>
            toStoredValues(entry.values, list.fields),
        );
    }
    return stored;
}

function storedSection(content: WorkSiteContent, part: HomePagePart): CopyValues | undefined {
    if (part === 'site') {
        const { name, tagline, description, author } = content;
        return { name, tagline, description, author };
    }
    return content[part] as CopyValues | undefined;
}

function toDraftSection(stored: CopyValues, { fields, list }: CopySection): DraftSection {
    if (!list) {
        return { values: toDraftValues(stored, fields), entries: [] };
    }
    const { [list.name]: storedEntries, ...values } = stored;
    const entries = ((storedEntries ?? []) as CopyValues[]).map((entry) =>
        newEntry(toDraftValues(entry, list.fields)),
    );
    return { values: toDraftValues(values, fields), entries };
}

export function toDraft(content: WorkSiteContent): HomePageDraft {
    const draft: HomePageDraft = {};
    for (const part of HOME_PAGE_PARTS) {
        const stored = storedSection(content, part);
        if (stored) {
            draft[part] = toDraftSection(stored, HOME_PAGE_SECTIONS[part]);
        }
    }
    return draft;
}

/** The cards that say something else than the stored copy. A blank at the end of a text is no change. */
export function changedParts(stored: WorkSiteContent, draft: HomePageDraft): HomePagePart[] {
    const before = toDraft(stored);
    return HOME_PAGE_PARTS.filter((part) => {
        const storedPart = before[part];
        const draftPart = draft[part];
        if (!storedPart || !draftPart) {
            return false;
        }
        const section = HOME_PAGE_SECTIONS[part];
        const textBefore = JSON.stringify(toStoredSection(storedPart, section));
        const textNow = JSON.stringify(toStoredSection(draftPart, section));
        return textBefore !== textNow;
    });
}

/** The copy to send: the stored one with the changed cards in it. */
export function toContent(stored: WorkSiteContent, draft: HomePageDraft): WorkSiteContent {
    let content: CopyValues = { ...stored };
    for (const part of changedParts(stored, draft)) {
        const section = toStoredSection(draft[part]!, HOME_PAGE_SECTIONS[part]);
        if (part === 'site') {
            content = { ...content, ...section };
        } else {
            content[part] = section;
        }
    }
    return content as unknown as WorkSiteContent;
}

function buttonProblem(value: unknown, isRequired: boolean): CopyProblem | null {
    const { label, href } = buttonOf(value);
    const hasLabel = label.trim() !== '';
    const hasLink = href.trim() !== '';
    const isEmpty = !hasLabel && !hasLink;
    if (isEmpty && isRequired) {
        return 'required';
    }
    if (isEmpty) {
        return null;
    }
    if (!hasLabel || !hasLink) {
        return 'buttonIncomplete';
    }
    if (!isSafeSiteHref(href)) {
        return 'unsafeLink';
    }
    return null;
}

function fieldProblem(value: unknown, field: CopyField): CopyProblem | null {
    const isRequired = field.isRequired === true;
    if (field.kind === 'button') {
        return buttonProblem(value, isRequired);
    }
    const isEmpty = textOf(value).trim() === '';
    if (isRequired && isEmpty) {
        return 'required';
    }
    return null;
}

function addProblems(
    problems: CopyProblems,
    path: string,
    values: CopyValues,
    fields: readonly CopyField[],
): void {
    for (const field of fields) {
        const problem = fieldProblem(values[field.name], field);
        if (problem) {
            problems[`${path}.${field.name}`] = problem;
        }
    }
}

/** What the API would refuse, in the cards the person changed. */
export function findProblems(draft: HomePageDraft, changed: readonly HomePagePart[]): CopyProblems {
    const problems: CopyProblems = {};
    for (const part of changed) {
        const { values, entries } = draft[part]!;
        const { fields, list } = HOME_PAGE_SECTIONS[part];
        addProblems(problems, part, values, fields);
        if (list) {
            entries.forEach((entry, index) => {
                addProblems(problems, `${part}.${list.name}.${index}`, entry.values, list.fields);
            });
        }
    }
    return problems;
}

function valueAsText(value: unknown, kind: CopyField['kind']): string {
    if (kind !== 'button') {
        return textOf(value).trim();
    }
    const { label, href } = buttonOf(value);
    return `${label} ${href}`.trim();
}

/** The person's own version of the changed cards as plain text, to keep it outside the form. */
export function changedText(
    draft: HomePageDraft,
    changed: readonly HomePagePart[],
    titleOf: (part: HomePagePart) => string,
): string {
    const textsOf = (values: CopyValues, fields: readonly CopyField[]) =>
        fields
            .map(({ name, kind }) => valueAsText(values[name], kind))
            .filter(Boolean)
            .join('\n');
    return changed
        .map((part) => {
            const { values, entries } = draft[part]!;
            const { fields, list } = HOME_PAGE_SECTIONS[part];
            const entryTexts = entries.map((entry) => textsOf(entry.values, list?.fields ?? []));
            return [titleOf(part), textsOf(values, fields), ...entryTexts]
                .filter(Boolean)
                .join('\n\n');
        })
        .join('\n\n\n');
}
