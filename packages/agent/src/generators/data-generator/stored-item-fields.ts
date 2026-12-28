import type { Brand, ItemData, MutableItemData } from '@ever-works/contracts';
import { plainName } from '../../utils/same-name';

/** What a run always finds, and what the generator works out with a rule of its own. */
const FIELDS_OF_THE_RUN: ReadonlySet<string> = new Set([
    'slug',
    'name',
    'description',
    'source_url',
    'price',
    'health',
    'source_validation',
    'relations',
    'updated_at',
]);

const BRAND_FIELDS: ReadonlySet<string> = new Set(['brand', 'brand_logo_url']);

/** Where a pipeline puts an item it found no category for. */
const PLACEHOLDER_CATEGORIES: ReadonlySet<string> = new Set(['uncategorized', 'others']);

type StoredBrand = ItemData['brand'] | null;

function isBrandEntry(brand: StoredBrand): brand is Brand {
    return typeof brand === 'object' && brand !== null;
}

function brandNameOf(brand: StoredBrand): string {
    if (isBrandEntry(brand)) {
        return plainName(brand.name);
    }
    return plainName(brand ?? '');
}

function isEmpty(value: unknown): boolean {
    if (value === undefined || value === null) {
        return true;
    }
    if (typeof value === 'string') {
        return value.trim() === '';
    }
    if (typeof value === 'object') {
        return Object.keys(value).length === 0;
    }
    return false;
}

function isPlaceholderCategory(category: unknown): boolean {
    const names = [category].flat();
    return names.every((name) => isEmpty(name) || PLACEHOLDER_CATEGORIES.has(String(name)));
}

/** A run says `featured: false` for every item it has no mark for. */
function isNotFound(field: string, value: unknown): boolean {
    if (field === 'featured') {
        return value !== true;
    }
    if (field === 'category') {
        return isPlaceholderCategory(value);
    }
    return isEmpty(value);
}

/** The brand and its logo belong together: the logo of one brand never stays beside another one. */
function brandToKeep(stored: ItemData, found: MutableItemData): Partial<ItemData> {
    const foundBrand = brandNameOf(found.brand);
    const isAnotherBrand = foundBrand !== '' && foundBrand !== brandNameOf(stored.brand);
    if (isAnotherBrand) {
        return {};
    }
    const kept: { -readonly [Field in 'brand' | 'brand_logo_url']?: ItemData[Field] } = {};
    const hasBrand = !isEmpty(stored.brand);
    if (hasBrand) {
        kept.brand = stored.brand;
    }
    const hasPair = hasBrand && !isEmpty(stored.brand_logo_url);
    const isLogoWithoutBrand = foundBrand === '' && hasPair;
    if (isLogoWithoutBrand || isEmpty(found.brand_logo_url)) {
        kept.brand_logo_url = stored.brand_logo_url;
    }
    return kept;
}

/**
 * The item an update writes: what the run found, and what the item has where the run found nothing.
 * A person may have put it there, and a run that was not asked for collections, brands or tags
 * says nothing about them. Keys a website's template added stay as well.
 */
export function keepStoredFields(
    stored: ItemData | undefined,
    found: MutableItemData,
): MutableItemData {
    if (!stored) {
        return found;
    }
    const foundValues = new Map<string, unknown>(Object.entries(found));
    const kept = Object.entries(stored).filter(([field, value]) => {
        const hasOwnRule = FIELDS_OF_THE_RUN.has(field) || BRAND_FIELDS.has(field);
        if (hasOwnRule || isEmpty(value)) {
            return false;
        }
        return isNotFound(field, foundValues.get(field));
    });
    return Object.assign({}, found, Object.fromEntries(kept), brandToKeep(stored, found));
}
