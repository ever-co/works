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
