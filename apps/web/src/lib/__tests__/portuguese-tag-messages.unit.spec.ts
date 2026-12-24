import { expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** Tasks and runners have labels, a word of their own: "etiqueta" stays right for those. */
it('calls a tag "tag" in every Portuguese text', () => {
    const english = new Map(textsOf('en'));

    const otherWord = textsOf('pt')
        .filter(([, text]) => /etiqueta/i.test(text))
        .filter(([path]) => !/label/i.test(english.get(path) ?? ''));

    expect(otherWord).toEqual([]);
});
