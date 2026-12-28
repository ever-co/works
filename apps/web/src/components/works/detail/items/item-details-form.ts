import type { ItemData } from '@/lib/api/types-only';
import { getCategoryNames } from '@/lib/utils/items';

/** The details of an item as the fields of its dialog hold them. */
export type ItemDetailsForm = {
    source_url: string;
    name: string;
    description: string;
    categories: string[];
    brand: string;
    brand_logo_url: string;
    images: string[];
    /** Id of the collection, empty for none. */
    collection: string;
};

export type ItemDetailsProblem = 'required' | 'invalidUrl' | 'categoriesRequired';

export type ItemDetailsProblems = Partial<Record<keyof ItemDetailsForm, ItemDetailsProblem>>;

export function isHttpUrl(value: string): boolean {
    if (!URL.canParse(value)) {
        return false;
    }
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
}

/** An item file edited by hand can hold a number, or nothing, where a text belongs. */
function textOf(value: unknown): string {
    return String(value ?? '').trim();
}

function listOf(values: readonly unknown[] | undefined): string[] {
    const texts = (values ?? []).map(textOf).filter((text) => text !== '');
    return [...new Set(texts)];
}

function brandNameOf(brand: ItemData['brand']): string {
    if (typeof brand === 'object' && brand !== null) {
        return textOf(brand.name);
    }
    return textOf(brand);
}

function brandLogoOf(item: ItemData): string {
    const ownLogo = textOf(item.brand_logo_url);
    if (ownLogo !== '') {
        return ownLogo;
    }
    if (typeof item.brand === 'object' && item.brand !== null) {
        return textOf(item.brand.logo_url);
    }
    return '';
}

export function itemDetailsForm(item: ItemData): ItemDetailsForm {
    return {
        source_url: textOf(item.source_url),
        name: textOf(item.name),
        description: textOf(item.description),
        categories: listOf(getCategoryNames(item.category)),
        brand: brandNameOf(item.brand),
        brand_logo_url: brandLogoOf(item),
        images: listOf(item.images),
        collection: textOf(item.collection),
    };
}

function isSameValue(before: string | string[], after: string | string[]): boolean {
    return JSON.stringify(before) === JSON.stringify(after);
}

/**
 * Only the fields somebody changed. The rest is not sent, so an item whose link is a path of its
 * own site, such as a generated post, can still get another name.
 */
export function changedItemDetails(
    before: ItemDetailsForm,
    after: ItemDetailsForm,
): Partial<ItemDetailsForm> {
    const trimmed: ItemDetailsForm = {
        source_url: after.source_url.trim(),
        name: after.name.trim(),
        description: after.description.trim(),
        categories: listOf(after.categories),
        brand: after.brand.trim(),
        brand_logo_url: after.brand_logo_url.trim(),
        images: listOf(after.images),
        collection: after.collection.trim(),
    };
    const fields = Object.keys(trimmed) as Array<keyof ItemDetailsForm>;
    const changed = fields.filter((field) => !isSameValue(before[field], trimmed[field]));
    return Object.fromEntries(changed.map((field) => [field, trimmed[field]]));
}

/** What keeps the changed fields from being saved, by field. */
export function itemDetailsProblems(changed: Partial<ItemDetailsForm>): ItemDetailsProblems {
    const problems: ItemDetailsProblems = {};
    if (changed.name === '') {
        problems.name = 'required';
    }
    if (changed.description === '') {
        problems.description = 'required';
    }
    if (changed.categories?.length === 0) {
        problems.categories = 'categoriesRequired';
    }
    if (changed.source_url !== undefined && !isHttpUrl(changed.source_url)) {
        problems.source_url = 'invalidUrl';
    }
    if (changed.brand_logo_url && !isHttpUrl(changed.brand_logo_url)) {
        problems.brand_logo_url = 'invalidUrl';
    }
    return problems;
}

/** A brand that is stored with an id, a logo or a website keeps them, as the API does. */
function brandAfterChange(
    brand: ItemData['brand'],
    changed: Partial<ItemDetailsForm>,
): ItemData['brand'] {
    if (changed.brand === '') {
        return undefined;
    }
    if (typeof brand !== 'object' || brand === null) {
        return changed.brand ?? brand;
    }
    const name = changed.brand ?? brand.name;
    if (changed.brand_logo_url === '') {
        return { ...brand, name, logo_url: undefined };
    }
    return { ...brand, name };
}

/** The changed fields as `item` holds them in the list. A new link is checked again. */
export function itemWithDetails(
    item: ItemData,
    changed: Partial<ItemDetailsForm>,
): Partial<ItemData> {
    const { categories, ...details } = changed;
    const update: { -readonly [Field in keyof ItemData]?: ItemData[Field] } = { ...details };
    if (categories) {
        update.category = categories;
    }
    if (changed.collection === '') {
        update.collection = undefined;
    }
    if (changed.source_url !== undefined) {
        update.health = { status: 'unchecked' };
        update.source_validation = undefined;
    }
    if (changed.brand !== undefined || changed.brand_logo_url !== undefined) {
        update.brand = brandAfterChange(item.brand, changed);
    }
    return update;
}
