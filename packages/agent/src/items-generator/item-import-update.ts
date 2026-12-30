import type { ItemData, MutableItemData } from '@ever-works/contracts';
import { CLEARABLE_IMPORT_FIELDS } from './column-mapping';
import type { UpdateItemDto } from './dto/update-item.dto';
import { brandLogoOf, detailsAfterEdit } from './item-details';
import type { ImportRowData } from './item-import-export.types';
import { tagsAfterEdit } from './item-tags';

type StoredItem = ItemData & { updated_at?: string };

function hasValue(value: unknown): boolean {
    if (Array.isArray(value)) {
        return value.length > 0;
    }
    return value !== undefined && value !== null && value !== '' && value !== false;
}

/** The empty cells of a row that take something away from the item. */
function fieldsToClear(stored: ItemData, row: ImportRowData, named: unknown[]): Set<string> {
    const values: Record<string, unknown> = { ...stored, brand_logo_url: brandLogoOf(stored) };
    const clears = CLEARABLE_IMPORT_FIELDS.filter((field) => {
        const isEmptied = named.includes(field) && row[field] === undefined;
        return isEmptied && hasValue(values[field]);
    });
    return new Set(clears);
}

/**
 * The categories of the item after the import. A file with the `category` column alone names the
 * first one, and the others stay. An empty `categories` cell next to it leaves only this one.
 */
function categoriesOf(stored: ItemData, row: ImportRowData, named: unknown[]): string[] {
    if (row.categories && row.categories.length > 0) {
        return row.categories;
    }
    const first = row.category ?? '';
    const isOnlyOne = named.includes('categories');
    if (isOnlyOne || !Array.isArray(stored.category)) {
        return [first];
    }
    return [first, ...stored.category.slice(1).map(String)];
}

/** The details of the row as an edit of the item sends them: an empty text or list takes away. */
function detailsOf(stored: ItemData, row: ImportRowData, named: unknown[], cleared: Set<string>) {
    const details: Partial<UpdateItemDto> = {
        name: row.name,
        description: row.description,
        categories: categoriesOf(stored, row, named),
        brand: row.brand,
        images: row.images,
    };
    if (cleared.has('brand')) {
        details.brand = '';
    }
    if (cleared.has('images')) {
        details.images = [];
    }
    if (cleared.has('brand_logo_url')) {
        details.brand_logo_url = '';
    } else if (row.brand_logo_url !== brandLogoOf(stored)) {
        details.brand_logo_url = row.brand_logo_url;
    }
    return details;
}

/**
 * What an import writes for an item that is there already: the stored item with the columns of the
 * file laid over it. Everything the file has no column for stays, such as the price, the
 * collection, the badges or a field somebody added by hand.
 */
export function itemAfterImport(
    existing: ItemData,
    row: ImportRowData,
    emptied: unknown,
): MutableItemData {
    const { updated_at: _updatedAt, ...stored } = existing as StoredItem;
    const named: unknown[] = Array.isArray(emptied) ? emptied : [];
    const cleared = fieldsToClear(stored, row, named);
    const sent = detailsOf(stored, row, named, cleared) as UpdateItemDto;
    const details = detailsAfterEdit(stored, sent);
    const item = { ...stored, ...details } as MutableItemData;

    if (cleared.has('tags')) {
        item.tags = [];
    } else if (row.tags) {
        item.tags = tagsAfterEdit(stored.tags, row.tags) as MutableItemData['tags'];
    }

    const wasFeatured = Boolean(stored.featured);
    if (cleared.has('featured')) {
        item.featured = false;
    } else if (row.featured !== undefined && row.featured !== wasFeatured) {
        item.featured = row.featured;
    }

    if (cleared.has('order')) {
        // The key stays: only a field that is there counts as changed by hand.
        item.order = undefined;
    } else if (row.order !== undefined) {
        item.order = row.order;
    }

    if (row.source_url !== stored.source_url) {
        item.source_url = row.source_url;
        item.health = { status: 'unchecked' };
        delete item.source_validation;
    }
    return item;
}
