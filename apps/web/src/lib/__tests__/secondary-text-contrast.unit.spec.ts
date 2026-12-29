// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TASK_PRIORITY_PRESENTATION } from '../task-priorities/catalog';

/** WCAG AA for text of a normal size. */
const READABLE = 4.5;

const css = readFileSync(resolve(process.cwd(), 'src/app/[locale]/globals.css'), 'utf8');

type Colours = Map<string, string>;

/** The variables of the first block that starts with `selector` and sets the grey of the text. */
function coloursOf(selector: string): Colours {
    const blocks = css.split(`\n${selector} {`).slice(1);
    const bodies = blocks.map((block) => block.slice(0, block.indexOf('\n}')));
    const body = bodies.find((text) => text.includes('--color-text-muted:')) ?? '';
    const variables = body.matchAll(/(--[\w-]+):\s*([^;]+);/g);
    return new Map([...variables].map(([, name, value]) => [name, value]));
}

const light = coloursOf('@theme');
const dark: Colours = new Map([...light, ...coloursOf('.dark')]);

function hexOf(name: string, colours: Colours): string {
    const value = colours.get(name) ?? '';
    const reference = value.match(/^var\((--[\w-]+)\)$/);
    if (reference) return hexOf(reference[1], colours);
    expect(value, name).toMatch(/^#[0-9a-f]{6}$/i);
    return value;
}

function luminance(hex: string): number {
    const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
    const [r, g, b] = channels.map((channel) => {
        if (channel <= 0.03928) return channel / 12.92;
        return ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string): number {
    const [darker, lighter] = [luminance(one), luminance(other)].sort((a, b) => a - b);
    return (lighter + 0.05) / (darker + 0.05);
}

describe('secondary text', () => {
    it.each([
        ['--color-background', light],
        ['--color-surface-secondary', light],
        ['--color-background-dark', dark],
        ['--color-surface-dark', dark],
        ['--color-card-dark', dark],
    ])('can be read on %s', (surface, colours) => {
        const text = hexOf('--color-text-secondary', colours);
        expect(contrast(text, hexOf(surface, colours))).toBeGreaterThanOrEqual(READABLE);
    });

    it('sits on a dark badge in the dark theme', () => {
        const { chip, pill } = TASK_PRIORITY_PRESENTATION.p3;
        expect(chip).toMatch(/\bdark:bg-/);
        expect(pill).toMatch(/\bdark:bg-/);
    });
});
