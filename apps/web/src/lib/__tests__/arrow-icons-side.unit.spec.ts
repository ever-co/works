// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

// An icon with a side in its name points along the text: "next" to the right in English, to the
// left in Arabic and Hebrew. So does an upright arrow after a quarter turn, the mark of a closed
// section. Each one turns there with an `rtl:` class, or stands in a list below.

// The test parses every component with such an icon: seconds, and minutes on a busy machine.
vi.setConfig({ testTimeout: 300_000 });

const SOURCE_ROOT = resolve(process.cwd(), 'src');

const HAS_A_SIDE = /Left|Right|^Send/;
const IS_UPRIGHT = /(?:Down|Up)$/;
const QUARTER_TURN = /(?<![\w:-])-?rotate-90\b/;
const TURNS = /rtl:(?:rotate-|-scale-x-100)/;

/** Icons that mean something other than the direction of the text. */
const ICONS_THAT_STAY = new Map([
    ['ArrowLeftRight', 'points both ways'],
    ['ArrowRightLeft', 'points both ways'],
    ['CornerLeftUp', 'goes one folder up'],
    ['CornerUpLeft', 'goes one folder up'],
]);

/** Components whose icons keep their side, as `file: reason`. */
const COMPONENTS_THAT_STAY = new Map([
    [
        'components/common/composer/AttachmentPreview.tsx',
        'the buttons left and right of the picture go with the arrow keys',
    ],
]);

/** Files that hand their icons to another component, which knows them and turns them. */
const TURNED_ELSEWHERE = new Map([
    [
        'components/command-palette/registry/commands.ts',
        'components/command-palette/PaletteRow.tsx',
    ],
    [
        'components/command-palette/registry/sections.ts',
        'components/command-palette/PaletteRow.tsx',
    ],
]);
const TURN_ICONS_OF_OTHERS = new Set(TURNED_ELSEWHERE.values());

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            return sourceFiles(path);
        }
        const isSource = /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.');
        return isSource ? [path] : [];
    });
}

/** Most files draw no such icon: they are not worth parsing. */
function mayPointAlongTheText(source: string): boolean {
    const imports = source.match(/import\s*\{[^}]*\}\s*from 'lucide-react'/g) ?? [];
    const hasIcons = imports.length > 0;
    const importsASide = imports.some((text) => /(?:Left|Right)|\bSend/.test(text));
    return importsASide || (hasIcons && QUARTER_TURN.test(source));
}

function visit(node: ts.Node, look: (node: ts.Node) => void): void {
    look(node);
    node.forEachChild((child) => visit(child, look));
}

/** The icons of the file whose lucide name fits, by the name the file gives them. */
function importedIcons(file: ts.SourceFile, fits: RegExp): Set<string> {
    const icons = new Set<string>();
    visit(file, (node) => {
        if (!ts.isImportSpecifier(node)) {
            return;
        }
        const from = node.parent.parent.parent.moduleSpecifier.getText();
        const icon = (node.propertyName ?? node.name).text;
        const isLucide = from.includes('lucide-react');
        if (isLucide && fits.test(icon) && !ICONS_THAT_STAY.has(icon)) {
            icons.add(node.name.text);
        }
    });
    return icons;
}

/** `const Chevron = open ? ChevronDown : ChevronRight` makes `Chevron` such an icon too. */
function chosenIcons(file: ts.SourceFile, icons: Set<string>): Set<string> {
    const chosen = new Set<string>();
    visit(file, (node) => {
        const isChoice =
            ts.isVariableDeclaration(node) &&
            node.initializer !== undefined &&
            ts.isConditionalExpression(node.initializer);
        if (!isChoice) {
            return;
        }
        const { whenTrue, whenFalse } = node.initializer as ts.ConditionalExpression;
        if (icons.has(whenTrue.getText()) || icons.has(whenFalse.getText())) {
            chosen.add(node.name.getText());
        }
    });
    return chosen;
}

/** The classes of an icon as written, with a constant like `chevronClass` replaced by its text. */
function classesOf(icon: ts.JsxOpeningLikeElement, file: ts.SourceFile): string {
    const attribute = icon.attributes.properties.find((property) => {
        return property.name?.getText() === 'className';
    });
    if (!attribute) {
        return '';
    }
    let classes = attribute.getText();
    visit(file, (node) => {
        const isNamed = ts.isVariableDeclaration(node) && ts.isIdentifier(node.name);
        if (isNamed && classes === `className={${node.name.getText()}}`) {
            classes = node.initializer?.getText() ?? '';
        }
    });
    return classes;
}

function isJsxTag(node: ts.Node): node is ts.JsxOpeningLikeElement {
    return ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node);
}

/** An icon used as a value, such as `icon: ArrowRight`: its classes are written somewhere else. */
function isHandedOn(node: ts.Node, icons: Set<string>): boolean {
    if (!ts.isIdentifier(node) || !icons.has(node.text)) {
        return false;
    }
    const parent = node.parent;
    const isTagName = isJsxTag(parent) || ts.isJsxClosingElement(parent);
    const isImport = ts.isImportSpecifier(parent);
    const isChoice = ts.isConditionalExpression(parent) && ts.isVariableDeclaration(parent.parent);
    return !isTagName && !isImport && !isChoice;
}

function iconsThatDoNotTurn(name: string, source: string): string[] {
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imported = importedIcons(file, HAS_A_SIDE);
    const drawn = new Set([...imported, ...chosenIcons(file, imported)]);
    const upright = importedIcons(file, IS_UPRIGHT);
    const found: string[] = [];
    visit(file, (node) => {
        const icon = isJsxTag(node) ? node.tagName.getText() : '';
        const classes = isJsxTag(node) ? classesOf(node, file) : '';
        const isOnItsSide = upright.has(icon) && QUARTER_TURN.test(classes);
        const pointsAlong = drawn.has(icon) || isOnItsSide;
        const isStill = pointsAlong && !TURNS.test(classes);
        if (isStill || isHandedOn(node, imported)) {
            const { line } = file.getLineAndCharacterOfPosition(node.getStart());
            found.push(`${name}:${line + 1}`);
        }
    });
    return found;
}

describe('icons that point along the text', () => {
    const IMPORT =
        "import { ArrowLeftRight, ArrowRight, ChevronDown, ChevronRight } from 'lucide-react';\n";

    it('finds one that keeps its side in Arabic and Hebrew', () => {
        const still = `${IMPORT}const Next = () => <ArrowRight className="w-4" />;`;
        expect(iconsThatDoNotTurn('next.tsx', still)).toEqual(['next.tsx:2']);

        const chosen = `${IMPORT}const Icon = open ? Down : ChevronRight;\nconst Row = () => <Icon />;`;
        expect(iconsThatDoNotTurn('row.tsx', chosen)).toEqual(['row.tsx:3']);

        const handedOn = `${IMPORT}const row = { icon: ArrowRight };`;
        expect(iconsThatDoNotTurn('rows.ts', handedOn)).toEqual(['rows.ts:2']);

        const closed = `${IMPORT}const Mark = () => <ChevronDown className={cn(!open && '-rotate-90')} />;`;
        expect(iconsThatDoNotTurn('mark.tsx', closed)).toEqual(['mark.tsx:2']);
    });

    it('accepts one that turns, and one that points both ways', () => {
        const turns = `${IMPORT}const Next = () => <ArrowRight className="w-4 rtl:rotate-180" />;`;
        expect(iconsThatDoNotTurn('next.tsx', turns)).toEqual([]);

        const named = `${IMPORT}const look = 'rtl:rotate-180';\nconst Next = () => <ArrowRight className={look} />;`;
        expect(iconsThatDoNotTurn('next.tsx', named)).toEqual([]);

        const bothWays = `${IMPORT}const Swap = () => <ArrowLeftRight className="w-4" />;`;
        expect(iconsThatDoNotTurn('swap.tsx', bothWays)).toEqual([]);

        const down = `${IMPORT}const Open = () => <ChevronDown className="rotate-180" />;`;
        expect(iconsThatDoNotTurn('open.tsx', down)).toEqual([]);

        const closed = `${IMPORT}const Mark = () => <ChevronDown className="-rotate-90 rtl:rotate-90" />;`;
        expect(iconsThatDoNotTurn('mark.tsx', closed)).toEqual([]);
    });

    it('turns every one in the app, except those listed with a reason', () => {
        const still = sourceFiles(SOURCE_ROOT).flatMap((path) => {
            const name = relative(SOURCE_ROOT, path).replaceAll('\\', '/');
            const handsIconsOn = TURNED_ELSEWHERE.has(name) || TURN_ICONS_OF_OTHERS.has(name);
            if (COMPONENTS_THAT_STAY.has(name) || handsIconsOn) {
                return [];
            }
            const source = readFileSync(path, 'utf8');
            if (!mayPointAlongTheText(source)) {
                return [];
            }
            return iconsThatDoNotTurn(name, source);
        });

        expect(still).toEqual([]);
    });

    it.each([...TURNED_ELSEWHERE])('%s leaves the turn to %s', (name, component) => {
        const parse = (path: string) => {
            const source = readFileSync(join(SOURCE_ROOT, path), 'utf8');
            return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
        };
        const handedOn = importedIcons(parse(name), HAS_A_SIDE);
        const known = importedIcons(parse(component), HAS_A_SIDE);

        expect(handedOn.size).toBeGreaterThan(0);
        expect([...handedOn].filter((icon) => !known.has(icon))).toEqual([]);
        expect(parse(component).text).toMatch(TURNS);
    });
});
