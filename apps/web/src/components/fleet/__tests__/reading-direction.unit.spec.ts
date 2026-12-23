import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sentences } from '@/lib/__tests__/moving-signs';

/**
 * A path, a command and its output read from left to right on every page. On
 * an Arabic or Hebrew page the browser otherwise moves the slash of
 * `/srv/garden` and the dollar sign of `$ npm ci` to the other end. jsdom does
 * not order text, so the rule is read from the sources: the elements made for
 * such text say their direction themselves, or isolate what they hold.
 */
const fleet = join(process.cwd(), 'src/components/fleet');

const sources = readdirSync(fleet, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx') && !name.endsWith('.spec.tsx'))
    .map((name) => ({
        name: relative(fleet, join(fleet, name)).replaceAll('\\', '/'),
        text: readFileSync(join(fleet, name), 'utf8'),
    }));

const machineTexts = sources.flatMap(({ name, text }) =>
    [...text.matchAll(/^\s*<(?:code|pre)\b[^>]*>\s*(?:<bdi>)?/gm)].map((match) => ({
        name,
        opening: match[0].trim(),
    })),
);

describe('Reading direction of machine text on the Fleet pages', () => {
    it('finds the commands and outputs', () => {
        expect(machineTexts.length).toBeGreaterThan(20);
    });

    it('names the direction of every command and output', () => {
        const undirected = machineTexts.filter(
            ({ opening }) => !opening.includes('dir=') && !opening.endsWith('<bdi>'),
        );

        expect(undirected).toEqual([]);
    });

    it('names the direction of a field whose example is a path', () => {
        const pathFields = sources.flatMap(({ name, text }) =>
            [...text.matchAll(/^( *)<input\b[\s\S]*?^\1\/>/gm)]
                .map((match) => ({ name, field: match[0] }))
                .filter(({ field }) => /placeholder="[/~.]/.test(field)),
        );

        expect(pathFields.length).toBeGreaterThan(1);
        expect(pathFields.filter(({ field }) => !field.includes('dir='))).toEqual([]);
    });

    it('names the direction of the image, command and variable fields of a container', () => {
        const containerFields = sources.flatMap(({ text }) =>
            [...text.matchAll(/^( *)<input\b[\s\S]*?^\1\/>/gm)]
                .map((match) => match[0])
                .filter((field) =>
                    /value=\{(?:form\.(?:image|command)|variable\.(?:name|value))\}/.test(field),
                ),
        );

        expect(containerFields).toHaveLength(4);
        expect(containerFields.filter((field) => !field.includes('dir="ltr"'))).toEqual([]);
    });
});

/**
 * Space, borders and round corners of one side follow the reading direction:
 * `ms-1` between a word and its count stays between them on a Hebrew page,
 * `ml-1` does not. A class is exempt when its line also says what the same
 * property does from right to left: `text-left rtl:text-right`.
 */
const ONE_SIDED =
    /(?<![\w:-])(?:[\w-]+:)*-?(?:(m)[lr]-|(p)[lr]-|(text)-(?:left|right)\b|(rounded)-[lr]\b|(border)-[lr]\b)/g;

function isOneSided(line: string): boolean {
    return [...line.matchAll(ONE_SIDED)].some((match) => {
        const property = match.slice(1).find(Boolean);
        return !new RegExp(`rtl:(?:[\\w-]+:)*-?${property}`).test(line);
    });
}

describe('Sides of the Fleet pages', () => {
    it('tells a mirrored class from one that keeps its side', () => {
        expect(isOneSided('className="ml-1"')).toBe(true);
        expect(isOneSided('className="ml-1 rtl:rotate-180"')).toBe(true);
        expect(isOneSided('className="text-left rtl:text-right"')).toBe(false);
        expect(isOneSided('className="ms-1 text-start"')).toBe(false);
    });

    it('names the start or the end instead of the left or the right', () => {
        const oneSided = sources.flatMap(({ name, text }) =>
            text
                .split('\n')
                .filter(isOneSided)
                .map((line) => `${name}: ${line.trim()}`),
        );

        expect(oneSided).toEqual([]);
    });

    it('turns the arrows that point along the line around', () => {
        const sideways = sources.flatMap(({ name, text }) =>
            [...text.matchAll(/<(?:Arrow|Chevron)(?:Left|Right|UpLeft|UpRight)\b[^>]*>/g)].map(
                (match) => ({ name, arrow: match[0] }),
            ),
        );

        expect(sideways.length).toBeGreaterThan(5);
        expect(sideways.filter(({ arrow }) => !arrow.includes('rtl:'))).toEqual([]);
    });

    it('keeps the headings of a table over the start of their column', () => {
        // The browser centers a heading cell when its row only says "start", the initial value.
        const centered = sources.flatMap(({ name, text }) =>
            [...text.matchAll(/<(?:table|thead|tr)\b[^>]*\btext-start\b/g)].map(() => name),
        );

        expect(centered).toEqual([]);
    });
});

/**
 * Inside a sentence no element can carry the direction, so the text itself
 * does: the invisible mark U+200E on both sides of the value keeps the slash of
 * `/srv/garden` in front.
 */
const MACHINE_VALUE = /(.?)\{(?:path|folder|command|url|root|flags?)\}(.?)/g;
const LEFT_TO_RIGHT_MARK = '\u200e';

describe.each(['ar', 'he'])('Machine text inside a sentence (%s)', (locale) => {
    const bundle = JSON.parse(
        readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8'),
    );
    const values = sentences(bundle.fleet, 'fleet').flatMap(({ key, text }) =>
        [...text.matchAll(MACHINE_VALUE)].map((match) => ({
            key,
            before: match[1],
            after: match[2],
        })),
    );

    it('stands between two left-to-right marks', () => {
        const bare = values.filter(
            ({ before, after }) => before !== LEFT_TO_RIGHT_MARK || after !== LEFT_TO_RIGHT_MARK,
        );

        expect(values.length).toBeGreaterThan(15);
        expect(bare).toEqual([]);
    });

    it('points from the first value to the second', () => {
        const backwards = sentences(bundle.fleet, 'fleet').filter(({ text }) => text.includes('→'));

        expect(backwards).toEqual([]);
    });
});
