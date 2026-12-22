import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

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
});

/**
 * Space, borders and round corners of one side follow the reading direction:
 * `ms-1` between a word and its count stays between them on a Hebrew page,
 * `ml-1` does not. A line that names its right-to-left variant is exempt.
 */
const ONE_SIDED =
    /(?<![\w:-])(?:[\w-]+:)*(?:-?m[lr]-|p[lr]-|text-(?:left|right)\b|rounded-[lr]\b|border-[lr]\b)/;

describe('Sides of the Fleet pages', () => {
    it('names the start or the end instead of the left or the right', () => {
        const oneSided = sources.flatMap(({ name, text }) =>
            text
                .split('\n')
                .filter((line) => ONE_SIDED.test(line) && !line.includes('rtl:'))
                .map((line) => `${name}: ${line.trim()}`),
        );

        expect(oneSided).toEqual([]);
    });

    it('keeps the headings of a table over the start of their column', () => {
        // The browser centers a heading cell when its row only says "start", the initial value.
        const centered = sources.flatMap(({ name, text }) =>
            [...text.matchAll(/<(?:table|thead|tr)\b[^>]*\btext-start\b/g)].map(() => name),
        );

        expect(centered).toEqual([]);
    });
});
