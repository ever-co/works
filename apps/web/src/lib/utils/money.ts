/** How many decimals an amount shows. Left out, the currency decides: two for dollars. */
export type MoneyDigits = Pick<
    Intl.NumberFormatOptions,
    | 'minimumFractionDigits'
    | 'maximumFractionDigits'
    | 'minimumSignificantDigits'
    | 'maximumSignificantDigits'
>;

/** For the axis of a chart, which has room for whole amounts only. */
export const WHOLE_AMOUNT: MoneyDigits = { maximumFractionDigits: 0 };

/** For a price inside a sentence: `$5`, and `$5.5` when it has cents. */
export const WITHOUT_EMPTY_CENTS: MoneyDigits = { minimumFractionDigits: 0 };

/** Two digits that say something, however small the amount: a real cost never reads as 0. */
export const SMALL_AMOUNT: MoneyDigits = {
    minimumSignificantDigits: 1,
    maximumSignificantDigits: 2,
};

/**
 * An amount of money, written the way the language of the page writes it. The currency is the one
 * it is charged in and never changes.
 *
 * US dollars keep the bare "$" in every language, because the texts around the amounts say "$" too.
 * Any other currency names itself ("CA$", "$CA"), so it is never taken for US dollars.
 */
export function formatMoney(
    amount: number,
    currency: string,
    locale: string,
    digits: MoneyDigits = {},
): string {
    const code = currency.toUpperCase();
    const currencyDisplay = code === 'USD' ? 'narrowSymbol' : 'symbol';
    try {
        const text = new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: code,
            currencyDisplay,
            ...digits,
        }).format(amount);
        if (code !== 'USD') {
            return text;
        }
        // Arabic has no narrow sign for US dollars and answers "US$".
        return text.replace('US$', '$');
    } catch {
        return `${amount.toFixed(2)} ${code}`;
    }
}

/** The same for an amount in cents, which is how the API sends money. */
export function formatMoneyCents(
    cents: number,
    currency: string,
    locale: string,
    digits?: MoneyDigits,
): string {
    return formatMoney(cents / 100, currency, locale, digits);
}

/** Some languages write US dollars this way, so people type it on every page. */
const LONG_DOLLAR_SIGN = 'US$';

/** What a person writes next to an amount in this currency, the longest first: `EUR`, `€`. */
export function currencySigns(currency: string, locale: string): string[] {
    const code = currency.toUpperCase();
    try {
        const signs = (['symbol', 'narrowSymbol'] as const).map((currencyDisplay) => {
            const format = new Intl.NumberFormat(locale, {
                style: 'currency',
                currency: code,
                currencyDisplay,
            });
            const sign = format.formatToParts(0).find((part) => part.type === 'currency');
            return sign?.value ?? code;
        });
        if (code === 'USD') signs.push(LONG_DOLLAR_SIGN);
        return [code, ...signs].sort((a, b) => b.length - a.length);
    } catch {
        return [code];
    }
}
