import { WORK_KINDS } from '@ever-works/contracts';
import { resolveGenerationProfile } from '../generators/site-content/generation-profile';
import {
    hasPrices,
    isPriceWithoutCurrency,
    priceOf,
    priceProblem,
    priceRefusal,
} from './item-price';

describe('the price of a product', () => {
    it.each([
        ['$24.00', '$24.00'],
        ['  24   EUR ', '24 EUR'],
        ['from €9 a month', 'from €9 a month'],
        [24.5, '24.5'],
        ['price ON request', 'Price on request'],
    ])('stores %p as "%s"', (entered, stored) => {
        expect(priceOf(entered)).toBe(stored);
    });

    it.each(['cheap', '', null, 'https://example.com/1', `$${'1'.repeat(40)}`])(
        'does not take %p for a price',
        (entered) => {
            expect(priceOf(entered)).toBeUndefined();
        },
    );

    it('belongs to the kinds whose generation writes one', () => {
        for (const kind of WORK_KINDS) {
            const isStore = resolveGenerationProfile(kind) === 'store';
            expect([kind, hasPrices(kind)]).toEqual([kind, isStore]);
        }
    });

    it('says why a price cannot be set', () => {
        expect(priceProblem('store', '$24.00')).toBeUndefined();
        expect(priceProblem('store', 'cheap')).toContain('needs a number or a currency sign');
        expect(priceProblem('directory', '$24.00')).toContain('product of a store');
    });

    it('names the refusal with a code beside its English text', () => {
        expect(priceRefusal('store', '$24.00')).toBeUndefined();
        expect(priceRefusal('store', 'cheap')).toEqual({
            message: priceProblem('store', 'cheap'),
            refusal_code: 'price_not_valid',
        });
        expect(priceRefusal('directory', '$24.00')).toEqual({
            message: priceProblem('directory', '$24.00'),
            refusal_code: 'price_only_in_store',
        });
    });

    it('can always be left out, and be taken away in a store', () => {
        expect(priceProblem('directory', undefined)).toBeUndefined();
        expect(priceProblem('directory', null)).toBeUndefined();
        expect(priceProblem('directory', '')).toBeUndefined();
        expect(priceProblem('store', null)).toBeUndefined();
        expect(priceProblem('store', ' ')).toBeUndefined();
    });

    it('knows a number without a currency', () => {
        expect(isPriceWithoutCurrency('24.50')).toBe(true);
        expect(isPriceWithoutCurrency('24 EUR')).toBe(false);
    });
});
