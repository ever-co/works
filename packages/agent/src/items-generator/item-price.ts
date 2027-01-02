import { getWorkCapabilities } from '@ever-works/contracts';
import {
    normalizeStorePrice,
    STORE_PRICE_MAX_LENGTH,
} from '../generators/data-generator/store-catalog';
import type { SubmitItemResponseDto } from './dto/submit-item-response.dto';

export const PRICE_NOT_VALID =
    `needs a number or a currency sign, at most ${STORE_PRICE_MAX_LENGTH} characters and no link, ` +
    `for example "$24.00". "Price on request" works too`;

export const PRICE_ONLY_IN_STORE = 'A price can only be set for a product of a store';

/** Whether the items of this kind of Work are products with a price. */
export function hasPrices(kind?: string | null): boolean {
    return getWorkCapabilities(kind).items.hasPrice === true;
}

/** A price a person entered or a file holds, as it is stored; nothing when it is no price. */
export function priceOf(value: unknown): string | undefined {
    const text = String(value ?? '');
    const isOnRequest = text.trim().toLowerCase() === 'price on request';
    if (isOnRequest) {
        return 'Price on request';
    }
    return normalizeStorePrice(text);
}

/** A price that is only a number: the store shows it as it is, without a currency. */
export function isPriceWithoutCurrency(price: string): boolean {
    return /^[\d.,\s]+$/.test(price);
}

/** Why this Work cannot take the price that was sent. Leaving it out or taking it away always works. */
export function priceProblem(
    kind: string | null | undefined,
    price: string | null | undefined,
): string | undefined {
    const isLeftOut = price === undefined;
    const isTakenAway = price === null || price?.trim() === '';
    if (isLeftOut || isTakenAway) {
        return undefined;
    }
    if (!hasPrices(kind)) {
        return PRICE_ONLY_IN_STORE;
    }
    if (priceOf(price)) {
        return undefined;
    }
    return `The price ${PRICE_NOT_VALID}`;
}

/** The part of an answer that says why an item was refused. */
export type ItemRefusal = Pick<SubmitItemResponseDto, 'message' | 'refusal_code'>;

/** What {@link priceProblem} says, with a code for the screens that have their own text for it. */
export function priceRefusal(
    kind: string | null | undefined,
    price: string | null | undefined,
): ItemRefusal | undefined {
    const message = priceProblem(kind, price);
    if (!message) {
        return undefined;
    }
    if (!hasPrices(kind)) {
        return { message, refusal_code: 'price_only_in_store' };
    }
    return { message, refusal_code: 'price_not_valid' };
}
