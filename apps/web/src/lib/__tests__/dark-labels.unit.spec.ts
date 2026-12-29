// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = resolve(process.cwd(), 'src');
const GLOBALS_CSS = readFileSync(resolve(SOURCE_ROOT, 'app/[locale]/globals.css'), 'utf8');

// WCAG 2.2, 1.4.3: normal text on its background.
const READABLE_CONTRAST = 4.5;

function valueIn(css: string, name: string): string {
    const match = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
    if (!match) {
        throw new Error(`${name} is not set`);
    }
    return match[1].trim();
}

/** The colour a variable has in the dark theme, `var()` followed to its hex value. */
function darkColour(name: string): string {
    const darkBlocks = [...GLOBALS_CSS.matchAll(/^\.dark \{([^}]*)\}/gm)];
    const darkCss = darkBlocks.map((block) => block[1]).join('\n');
    let source = GLOBALS_CSS;
    if (darkCss.includes(`${name}:`)) {
        source = darkCss;
    }
    const value = valueIn(source, name);
    const reference = /^var\((--[a-z-]+)\)$/.exec(value);
    if (reference) {
        return darkColour(reference[1]);
    }
    return value;
}

function luminance(hex: string): number {
    const [red, green, blue] = [1, 3, 5].map((start) => {
        const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
        if (channel <= 0.04045) {
            return channel / 12.92;
        }
        return ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
    const [darker, lighter] = [luminance(first), luminance(second)].sort((a, b) => a - b);
    return (lighter + 0.05) / (darker + 0.05);
}

function componentFiles(): string[] {
    return readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.tsx?$/.test(file) && !file.includes('.spec.'))
        .map((file) => join(SOURCE_ROOT, file));
}

describe('labels in the dark theme', () => {
    it.each(['--color-text-secondary', '--color-text-muted'])('%s is readable', (name) => {
        const onSurface = contrast(darkColour(name), darkColour('--color-surface-dark'));
        expect(onSurface).toBeGreaterThanOrEqual(READABLE_CONTRAST);
    });

    it('gives every grey pill a dark background', () => {
        const greyPill = /'(bg-surface-secondary [^']*text-text-(?:secondary|muted)[^']*)'/g;
        const pills = componentFiles().flatMap((file) =>
            [...readFileSync(file, 'utf8').matchAll(greyPill)].map((match) => match[1]),
        );
        expect(pills.length).toBeGreaterThan(0);
        expect(pills.filter((pill) => !pill.includes('dark:bg-'))).toEqual([]);
    });
});
