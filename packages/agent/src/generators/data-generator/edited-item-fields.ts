import { isDeepStrictEqual } from 'node:util';
import { ITEM_FIELDS_SET_BY_HAND, type ItemData } from '@ever-works/contracts';

/** No value, in any of the forms an item can hold it. An item that is not featured has no mark. */
function withoutEmptyForm(value: unknown): unknown {
    const isEmptyList = Array.isArray(value) && value.length === 0;
    if (value === undefined || value === '' || value === false || isEmptyList) {
        return null;
    }
    return value;
}

/** The fields somebody changed by hand. A file can be edited too, so what it lists is checked. */
export function editedFieldsOf(item: Pick<ItemData, 'edited_fields'> | undefined): string[] {
    const listed: unknown = item?.edited_fields;
    if (!Array.isArray(listed)) {
        return [];
    }
    return listed.filter((field): field is string => typeof field === 'string');
}

/**
 * The fields of the item that were changed by hand, once `changes` is written: those the item
 * lists already, and those that get another value now. A field sent with the value it has is
 * nobody's change.
 */
export function editedFieldsAfter(before: ItemData, changes: Partial<ItemData>): string[] {
    const changed = ITEM_FIELDS_SET_BY_HAND.filter((field) => {
        if (!(field in changes)) {
            return false;
        }
        const old = withoutEmptyForm(before[field]);
        return !isDeepStrictEqual(old, withoutEmptyForm(changes[field]));
    });
    return [...new Set([...editedFieldsOf(before), ...changed])];
}
