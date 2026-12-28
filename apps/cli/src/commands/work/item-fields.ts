import { validateUrl } from '@ever-works/cli-shared';
import type { SubmitItemDto } from '../../services/api.service';
import { splitList } from './command-line-values';

/** What a person can say about an item, in a question, in an option or in a file. */
export type ItemFieldKey =
    | 'source_url'
    | 'name'
    | 'description'
    | 'category'
    | 'tags'
    | 'brand'
    | 'brand_logo_url'
    | 'images';

export interface ItemField {
    key: ItemFieldKey;
    option: string;
    label: string;
    question: string;
    isRequired: boolean;
    /** The most values of a list. Without it the field takes one value. */
    maxValues?: number;
    check: (value: string) => string | true;
}

function maxLength(label: string, max: number) {
    return (value: string): string | true => {
        if (value.length > max) {
            return `${label} must be at most ${max} characters long`;
        }
        return true;
    };
}

function checkUrl(value: string): string | true {
    return validateUrl(value).error ?? true;
}

/** The bounds are the ones of the API, so a wrong value is named before anything is sent. */
export const ITEM_FIELDS: ItemField[] = [
    {
        key: 'source_url',
        option: '--url',
        label: 'Item URL',
        question: 'Item URL:',
        isRequired: true,
        check: checkUrl,
    },
    {
        key: 'name',
        option: '--name',
        label: 'Item name',
        question: 'Item name:',
        isRequired: true,
        check: maxLength('Item name', 200),
    },
    {
        key: 'description',
        option: '--description',
        label: 'Item description',
        question: 'Item description:',
        isRequired: true,
        check: maxLength('Item description', 5000),
    },
    {
        key: 'category',
        option: '--category',
        label: 'Item category',
        question: 'Item category:',
        isRequired: true,
        check: maxLength('Item category', 200),
    },
    {
        key: 'tags',
        option: '--tags',
        label: 'Tags',
        question: 'Tags (comma-separated, optional):',
        isRequired: false,
        maxValues: 50,
        check: maxLength('A tag', 50),
    },
    {
        key: 'brand',
        option: '--brand',
        label: 'Brand',
        question: 'Brand (optional):',
        isRequired: false,
        check: maxLength('Brand', 200),
    },
    {
        key: 'brand_logo_url',
        option: '--brand-logo-url',
        label: 'Brand logo URL',
        question: 'Brand logo URL (optional):',
        isRequired: false,
        check: checkUrl,
    },
    {
        key: 'images',
        option: '--images',
        label: 'Image URLs',
        question: 'Image URLs (comma-separated, optional):',
        isRequired: false,
        maxValues: Infinity,
        check: checkUrl,
    },
];

export function isList(field: ItemField): boolean {
    return field.maxValues !== undefined;
}

export function checkValues(field: ItemField, values: string[]): string | true {
    const filled = values.map((value) => value.trim()).filter(Boolean);
    if (filled.length === 0) {
        return !field.isRequired || `${field.label} is required`;
    }
    const max = field.maxValues ?? 1;
    if (filled.length > max) {
        return `${field.label}: at most ${max}`;
    }
    for (const value of filled) {
        const verdict = field.check(value);
        if (verdict !== true) {
            return verdict;
        }
    }
    return true;
}

/** Whether a text answers the question about this field. A list is written with commas. */
export function checkItemText(field: ItemField, text: string): string | true {
    if (isList(field)) {
        return checkValues(field, splitList(text));
    }
    return checkValues(field, [text]);
}

export type ItemTexts = Partial<Record<ItemFieldKey, string>>;

function readList(text: string | undefined): string[] | undefined {
    if (text === undefined) {
        return undefined;
    }
    return splitList(text);
}

/** The item for texts that passed {@link checkItemText}. An empty list takes the old values away. */
export function buildItem(texts: ItemTexts, featured: boolean | undefined): SubmitItemDto {
    return {
        name: texts.name ?? '',
        description: texts.description ?? '',
        source_url: texts.source_url ?? '',
        category: texts.category,
        tags: readList(texts.tags),
        brand: texts.brand || undefined,
        brand_logo_url: texts.brand_logo_url || undefined,
        images: readList(texts.images),
        featured,
    };
}
