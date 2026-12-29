import type { Brand, ItemData, MutableItemData } from '@ever-works/contracts';
import { plainName } from '../../utils/same-name';
import { editedFieldsOf } from './edited-item-fields';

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

/**
 * The brand and its logo belong together: the logo of one brand never stays beside another one, and
 * when somebody changed one of the two by hand, a run that found another brand changes neither.
 */
function brandToKeep(
    stored: ItemData,
    found: MutableItemData,
    edited: ReadonlySet<string>,
): Partial<ItemData> {
    const isSetByHand = edited.has('brand') || edited.has('brand_logo_url');
    const foundBrand = brandNameOf(found.brand);
    const isAnotherBrand = foundBrand !== '' && foundBrand !== brandNameOf(stored.brand);
    if (isAnotherBrand && !isSetByHand) {
        return {};
    }
    const kept: { -readonly [Field in 'brand' | 'brand_logo_url']?: ItemData[Field] } = {};
    const hasBrand = !isEmpty(stored.brand);
    if (isSetByHand || hasBrand) {
        kept.brand = stored.brand;
    }
    const hasPair = hasBrand && !isEmpty(stored.brand_logo_url);
    const isBrandSettled = hasPair || edited.has('brand');
    const isLogoWithoutBrand = foundBrand === '' && isBrandSettled;
    const isLogoOfAnother = isAnotherBrand || isLogoWithoutBrand;
    const keepsLogo =
        isLogoOfAnother || edited.has('brand_logo_url') || isEmpty(found.brand_logo_url);
    if (keepsLogo) {
        kept.brand_logo_url = stored.brand_logo_url;
    }
    return kept;
}

/** The brand is kept with its logo, the price by the generator, and the slug is the item's place. */
const HAVE_THEIR_OWN_RULE: ReadonlySet<string> = new Set([...BRAND_FIELDS, 'price', 'slug']);

/** What somebody changed by hand, as it is stored. A field that was emptied stays empty. */
function fieldsSetByHand(stored: ItemData, edited: ReadonlySet<string>): Partial<ItemData> {
    const values = new Map<string, unknown>(Object.entries(stored));
    const fields = [...edited].filter((field) => !HAVE_THEIR_OWN_RULE.has(field));
    return Object.fromEntries(fields.map((field) => [field, values.get(field)]));
}

/**
 * The item an update writes: what the run found, and what the item has where the run found nothing.
 * A person may have put it there, and a run that was not asked for collections, brands or tags
 * says nothing about them. Keys a website's template added stay as well. A field somebody changed
 * by hand stays whatever the run found.
 */
export function keepStoredFields(
    stored: ItemData | undefined,
    found: MutableItemData,
): MutableItemData {
    if (!stored) {
        return found;
    }
    const edited = new Set(editedFieldsOf(stored));
    const foundValues = new Map<string, unknown>(Object.entries(found));
    const kept = Object.entries(stored).filter(([field, value]) => {
        const hasOwnRule = FIELDS_OF_THE_RUN.has(field) || BRAND_FIELDS.has(field);
        if (hasOwnRule || isEmpty(value)) {
            return false;
        }
        return isNotFound(field, foundValues.get(field));
    });
    const keptFields = {
        ...Object.fromEntries(kept),
        ...brandToKeep(stored, found, edited),
        ...fieldsSetByHand(stored, edited),
    };
    return Object.assign({}, found, keptFields);
}

/**
 * The item a sync with the Work's source writes: the source's, with what somebody changed by hand
 * in this Work. A field that was changed by hand in the source too comes from there.
 */
export function keepFieldsSetByHand<T extends ItemData>(stored: ItemData | undefined, item: T): T {
    const editedInSource = editedFieldsOf(item);
    const edited = editedFieldsOf(stored).filter((field) => !editedInSource.includes(field));
    if (!stored || edited.length === 0) {
        return item;
    }
    const values = new Map<string, unknown>(Object.entries(stored));
    const fields = edited.filter((field) => field !== 'slug');
    const kept = Object.fromEntries(fields.map((field) => [field, values.get(field)]));
    return Object.assign({}, item, kept, { edited_fields: [...editedInSource, ...edited] });
}
