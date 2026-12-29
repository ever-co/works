import { formatMoneyCents } from './money';

const EXAMPLE_PRICE_CENTS = 2_400;

/** The price the texts about a price show as an example, the way the language writes it. */
export function examplePrice(locale: string): string {
    return formatMoneyCents(EXAMPLE_PRICE_CENTS, 'usd', locale);
}
