import type { Brand, ItemData } from '@ever-works/contracts';
import type { UpdateItemDto } from './dto/update-item.dto';

/** What somebody can correct in an item after it was added. The slug stays, so links keep working. */
export type ItemDetails = Pick<
    ItemData,
    'name' | 'description' | 'category' | 'brand' | 'brand_logo_url' | 'images' | 'collection'
>;

export const ITEM_DETAIL_FIELDS = [
    'name',
    'description',
    'categories',
    'brand',
    'brand_logo_url',
    'images',
    'collection',
] as const satisfies ReadonlyArray<keyof UpdateItemDto>;

type StoredBrand = ItemData['brand'];

function isBrandEntry(brand: unknown): brand is Brand {
    return typeof brand === 'object' && brand !== null;
}

/** The logo of an item: its own, or the one that stands in its brand. */
export function brandLogoOf(item: Pick<ItemData, 'brand' | 'brand_logo_url'>): string {
    if (item.brand_logo_url) {
        return item.brand_logo_url;
    }
    if (isBrandEntry(item.brand)) {
        return item.brand.logo_url ?? '';
    }
    return '';
}

function withoutRepeats(values: readonly string[]): string[] {
    const filled = values.map((value) => value.trim()).filter((value) => value !== '');
    return [...new Set(filled)];
}

/** One category stays a single word in an item that stores it that way. */
function categoryAfterEdit(
    existing: ItemData['category'] | undefined,
    sent: readonly string[],
): ItemData['category'] | undefined {
    const names = withoutRepeats(sent);
    if (names.length === 0) {
        return existing;
    }
    const storesList = Array.isArray(existing);
    if (names.length === 1 && !storesList) {
        return names[0];
    }
    return names;
}

/** A brand that is stored with an id, a logo or a website keeps them under its new name. */
function brandAfterEdit(existing: StoredBrand, sent: string): StoredBrand {
    const name = sent.trim();
    if (name === '') {
        return undefined;
    }
    if (isBrandEntry(existing)) {
        return { ...existing, name };
    }
    return name;
}

/** A logo can also stand in the brand itself, where it would show again after it was taken away. */
function brandWithoutLogo(brand: StoredBrand): StoredBrand {
    if (!isBrandEntry(brand)) {
        return brand;
    }
    const { logo_url: _logo, ...rest } = brand;
    return rest;
}

/**
 * The details of `existing` that `sent` changes. A field that was left out, or sent as null, is not
 * in the answer and stays as it is. An empty brand, logo, collection or list of images takes the
 * value away.
 */
export function detailsAfterEdit(existing: ItemData, sent: UpdateItemDto): Partial<ItemDetails> {
    const details: { -readonly [Field in keyof ItemDetails]?: ItemDetails[Field] } = {};

    const name = sent.name?.trim();
    if (name) {
        details.name = name;
    }

    const description = sent.description?.trim();
    if (description) {
        details.description = description;
    }

    if (Array.isArray(sent.categories)) {
        details.category = categoryAfterEdit(existing.category, sent.categories);
    }

    if (typeof sent.brand === 'string') {
        details.brand = brandAfterEdit(existing.brand, sent.brand);
    }

    if (typeof sent.brand_logo_url === 'string') {
        const logo = sent.brand_logo_url.trim();
        details.brand_logo_url = logo || null;
        if (logo === '' && isBrandEntry(existing.brand)) {
            const brand = 'brand' in details ? details.brand : existing.brand;
            details.brand = brandWithoutLogo(brand);
        }
    }

    if (Array.isArray(sent.images)) {
        details.images = withoutRepeats(sent.images);
    }

    if (typeof sent.collection === 'string') {
        details.collection = sent.collection.trim() || undefined;
    }

    return details;
}
