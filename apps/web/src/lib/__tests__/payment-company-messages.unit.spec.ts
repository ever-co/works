import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** The name of the company that handles payments, where a language had two of them. */
const NAMES: Record<string, RegExp> = {
    bg: /доставчика? на платежни услуги/i,
    de: /Zahlungsdienstleister/,
    it: /fornitore di servizi di pagamento/i,
    ja: /決済代行会社/,
    nl: /betaalprovider/i,
    pl: /dostawc(a|y|ę|ą) płatności/i,
    pt: /provedor de pagamentos/i,
};

describe('the name of the payment company', () => {
    const naming = new Set(
        textsOf('en')
            .filter(([, text]) => /payment provider/i.test(text))
            .map(([path]) => path),
    );

    it.each(Object.entries(NAMES))('is the same in every text in %s', (locale, name) => {
        const others = textsOf(locale)
            .filter(([path]) => naming.has(path))
            .filter(([, text]) => !name.test(text));

        expect(naming.size).toBeGreaterThan(0);
        expect(others).toEqual([]);
    });
});
