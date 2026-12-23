import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(__dirname, '..', '..');

/**
 * `pl-9`, `mr-2`, `left-3` or `text-left` keep their side in Arabic and Hebrew. `left-1/2` centres,
 * `rtl:text-right` speaks of these languages only, and `text-left rtl:text-right` names both sides.
 */
const FIXED_SIDE =
    /(?<=[\s'"`:])(?<!\brtl:)-?(?:(?:left|right|m[lr]|p[lr])-(?!1\/2)(?:[\d.]+|auto|full|px|\[)|text-(?:left|right)\b(?! rtl:text-)|(?:border|rounded)-[lr]\b|rounded-[tb][lr]\b)[^\s'"`]*/g;

/** The text field itself, and what stands in the middle of its height: an icon, a button, a check mark. */
const FIELD_PART =
    /<(?:input|Input|Textarea|ComboboxInput)\b(?:=>|[^>])*>|<\w+\b(?:=>|[^>])*\babsolute\b[^>]*\btop-1\/2\b(?:=>|[^>])*>|<Combobox\w+\b(?:=>|[^>])*>/g;

/** An icon beside a text: `<Plus className="me-1 h-4 w-4" />`. */
const ICON = /<(?:svg|[A-Z]\w*)\b(?:=>|[^>])*[\s'"](?:[wh]|size)-\d(?:=>|[^>])*>/g;

/** The filled part of a bar, or a check mark over the whole height of a row. */
const FULL_HEIGHT_PART = /<\w+\b(?:=>|[^>])*\babsolute inset-y-0\b(?:=>|[^>])*>/g;

const TABLE_PART = /<(?:table|caption|thead|tbody|tfoot|tr|th|td)\b(?:=>|[^>])*>/g;

/** The text of a row, a menu entry or a card, also when its classes stand in a constant. */
const TEXT_SIDE = /(?<=[\s'"`:])(?<!\brtl:)text-(?:left|right)\b(?! rtl:text-)/;

/** A table of code, commands or paths reads from the left everywhere. */
const READS_FROM_THE_LEFT = /\bdir="ltr"/;

const OPENING_TAG = /<\w[\w.]*\b(?:=>|[^>])*>/g;

/** `dir="auto"` follows the text of the element, and code reads from the left everywhere. */
const OWN_DIRECTION = /^<(?:bdi|code|kbd|pre)\b|\sdir=/;

const FOLLOWING_SIDE =
    /(?<=[\s'"`:])-?(?:[mp][se]-|(?:start|end)-|(?:border|rounded)-[se]\b|rounded-[se][se]\b)[^\s'"`]*/g;

/** The prompt box, the voice bar in it, the footer, and the banner at the top. */
const AROUND_EVERY_PAGE =
    /^components\/(?:footer\/|common\/PromptComposer\.|common\/composer\/VoiceBar\.|dashboard\/JobRuntimeDegradedBanner\.)/;

interface SourceFile {
    path: string;
    text: string;
}

function readSource(file: string): SourceFile {
    return {
        path: relative(SOURCE, file).split(sep).join('/'),
        text: readFileSync(file, 'utf8'),
    };
}

function componentsIn(folder: string): SourceFile[] {
    return readdirSync(join(SOURCE, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .filter((entry) => entry.name.endsWith('.tsx') && !entry.name.includes('.spec.'))
        .map((entry) => readSource(join(entry.parentPath, entry.name)));
}

function fixedSides({ path, text }: SourceFile, part: RegExp): string[] {
    const elements = text.match(part) ?? [];

    return elements
        .filter((element) => !READS_FROM_THE_LEFT.test(element))
        .flatMap((element) => element.match(FIXED_SIDE) ?? [])
        .map((side) => `${path}: ${side}`);
}

/**
 * On an Arabic page the headings of a table stood on the left of their column
 * and the icon of a search field at the end of the field.
 */
describe('the parts every page is built from', () => {
    const components = componentsIn('components');
    const files = [...components, ...componentsIn('app')];

    it('places the cells of a table by the reading direction', () => {
        expect(files.flatMap((file) => fixedSides(file, TABLE_PART))).toEqual([]);
    });

    it('keeps the icon of a field and the room for it on the same side', () => {
        expect(files.flatMap((file) => fixedSides(file, FIELD_PART))).toEqual([]);
    });

    it('keeps the gap between an icon and its text', () => {
        expect(files.flatMap((file) => fixedSides(file, ICON))).toEqual([]);
    });

    it('fills a progress bar from the side the page starts', () => {
        expect(files.flatMap((file) => fixedSides(file, FULL_HEIGHT_PART))).toEqual([]);
    });

    it('has no fixed side in the components every page shares', () => {
        const shared = components.filter(({ path }) => path.startsWith('components/ui/'));

        expect(shared.flatMap((file) => fixedSides(file, /[^\n]+/g))).toEqual([]);
    });

    it('has no fixed side in the prompt box and in the parts around every page', () => {
        const parts = components.filter(({ path }) => AROUND_EVERY_PAGE.test(path));

        expect(parts.length).toBeGreaterThan(3);
        expect(parts.flatMap((file) => fixedSides(file, /[^\n]+/g))).toEqual([]);
    });

    it('starts the text of a row, a menu entry and a card where the page starts', () => {
        const fixed = files.filter(({ text }) => TEXT_SIDE.test(text));

        expect(fixed.map(({ path }) => path)).toEqual([]);
    });

    it('leaves the side of an element with its own direction to the element around it', () => {
        const turnedByTheirText = files.flatMap(({ path, text }) =>
            (text.match(OPENING_TAG) ?? [])
                .filter((tag) => OWN_DIRECTION.test(tag))
                .flatMap((tag) => tag.match(FOLLOWING_SIDE) ?? [])
                .map((side) => `${path}: ${side}`),
        );

        expect(turnedByTheirText).toEqual([]);
    });

    it('keeps the headings of a table at the start of their column', () => {
        const styles = readFileSync(join(SOURCE, 'app/[locale]/globals.css'), 'utf8');

        expect(styles).toMatch(/\.text-start th \{\s*text-align: inherit;/);
    });
});
