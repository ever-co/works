import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { hiddenByQuoting } from './area-strings';

const HELP = 'See the <b>help</b> of the page';
const RUNS = '{count, plural, one {# run} other {# runs}} left';

function render(message: string): string {
    const translator = createTranslator({ locale: 'fr', messages: { message } });
    return translator.markup('message', { b: (chunks) => `[b:${chunks}]`, count: 2 });
}

describe('hiddenByQuoting', () => {
    it('reads a tag or a plural after an apostrophe as raw text, as the formatter does', () => {
        expect(render("Voir l'<b>aide</b> d'Ever")).toBe('Voir l<b>aide</b> dEver');
        expect(render("Il reste d'{count, plural, one {# run} other {# runs}} l'autre")).toBe(
            'Il reste d{count, plural, one {# run} other {# runs}} lautre',
        );
    });

    it('names a tag an apostrophe hides', () => {
        expect(hiddenByQuoting(HELP, "Voir l'<b>aide</b> d'Ever")).toEqual(['<b>']);
    });

    it('names a plural an apostrophe hides', () => {
        const translation =
            "Il reste d'{count, plural, one {# exécution} other {# exécutions}} l'autre";
        expect(hiddenByQuoting(RUNS, translation)).toEqual(['{count, ...}']);
    });

    it('names a tag hidden by an apostrophe left open to the end', () => {
        expect(hiddenByQuoting(HELP, "Voir l'<b>aide</b> de la page")).toEqual(['<b>']);
    });

    it('leaves alone an apostrophe the formatter shows as it is', () => {
        expect(hiddenByQuoting(HELP, "Voir l''<b>aide</b> de la page")).toEqual([]);
        expect(hiddenByQuoting(HELP, 'Voir l’<b>aide</b> d’Ever')).toEqual([]);
        expect(
            hiddenByQuoting(
                RUNS,
                "{count, plural, one {# exécution} other {# exécutions}} d'avance",
            ),
        ).toEqual([]);
    });

    it('leaves alone text quoted in English and in the translation', () => {
        expect(
            hiddenByQuoting("mcp__'<'name>__'<'tool>", "mcp__'<'name>__'<'tool> est le nom"),
        ).toEqual([]);
        expect(hiddenByQuoting("Cluster '{name}'", "Grappe '{name}'")).toEqual([]);
    });
});
