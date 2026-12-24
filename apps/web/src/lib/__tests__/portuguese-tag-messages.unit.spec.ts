import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** Examples of what a person types: "tag" is a verb there, or the sentence is worded freely. */
const EXAMPLES = /^dashboard\.(missionsPage\.quickAdd|newPage)\.examples\./;

describe('the Portuguese word for a tag', () => {
    const english = new Map(textsOf('en'));
    const portuguese = textsOf('pt').filter(([path]) => !EXAMPLES.test(path));

    it('is "tag" in every text that names one', () => {
        const naming = portuguese.filter(([path]) => /\btags?\b/i.test(english.get(path) ?? ''));
        const without = naming.filter(([, text]) => !/\btags?\b/i.test(text));

        expect(naming).not.toEqual([]);
        expect(without).toEqual([]);
    });

    /** Tasks and runners have labels, which are another thing: "etiqueta" stays right for those. */
    it('is never "etiqueta"', () => {
        const otherWord = portuguese
            .filter(([, text]) => /etiqueta/i.test(text))
            .filter(([path]) => !/label/i.test(english.get(path) ?? ''));

        expect(otherWord).toEqual([]);
    });
});
