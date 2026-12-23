// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { compile } from 'tailwindcss';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

// Tailwind draws nothing for a colour class whose colour the theme does not define
// (`bg-surface-hover` without `--color-surface-hover`), and nothing warns. This builds every
// class string of the web app with the app's own globals.css, so the theme is the only list.

const WEB_ROOT = process.cwd();
const SOURCE_ROOT = resolve(WEB_ROOT, 'src');
const GLOBALS_CSS = resolve(SOURCE_ROOT, 'app/[locale]/globals.css');

// The last test parses every source file of the app: 15 to 30 s, and minutes on a busy machine.
vi.setConfig({ testTimeout: 300_000 });

// Tailwind's utilities that take a colour. A class with one of these roots and a plain name
// after it (`text-sm`, `bg-danger/10`) must produce CSS; `text-[13px]` and `bg-[#fff]` are
// arbitrary values and need no theme entry.
const COLOUR_UTILITY =
    /^-?(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|divide|fill|stroke|from|via|to|accent|caret|decoration|placeholder|shadow|inset-shadow|inset-ring)-[a-z][a-z0-9-]*(?:\/[0-9]+)?$/;

const EDGE_PUNCTUATION = /^[`'"{}(),?]+|[`'"{}(),?]+$/g;

// Helpers that join class names: every string passed to them is a class list, one class too.
const CLASS_HELPERS = new Set(['cn', 'clsx', 'cva', 'twMerge', 'twJoin']);
// A prop or binding whose name says it holds classes: `className`, `trackClass`, `BADGE_CLASSES`.
const CLASS_HOLDER_NAME = /class(?:_?(?:es|names?))?$/i;
// Marker classes that variants read and that build no CSS of their own.
const MARKER_CLASSES = new Set(['group', 'peer']);

interface ClassString {
    tokens: string[];
    where: string;
    inClassContext: boolean;
}

interface ClassUse {
    token: string;
    where: string;
}

function isSourceFile(path: string): boolean {
    const isScript = ['.ts', '.tsx'].includes(extname(path));
    const isTest = /\.(spec|test)\.tsx?$/.test(path) || path.includes('__tests__');
    const isDeclaration = path.endsWith('.d.ts');
    return isScript && !isTest && !isDeclaration;
}

function sourceFiles(dir: string): string[] {
    const found: string[] = [];
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            found.push(...sourceFiles(path));
        } else if (isSourceFile(path)) {
            found.push(path);
        }
    }
    return found;
}

/** `dark:hover:bg-x/10!` → `bg-x/10`: the utility without its variants and important flag. */
function utilityOf(token: string): string {
    const withoutImportant = token.replace(/^!|!$/g, '');
    const parts = withoutImportant.split(':');
    return parts[parts.length - 1];
}

function isColourUtility(token: string): boolean {
    return COLOUR_UTILITY.test(utilityOf(token));
}

function hasVariantOrModifier(token: string): boolean {
    return token.includes(':') || token.includes('/');
}

/**
 * The words of a string or template part. Next to a `${...}` a word is only a piece
 * (`bg-${tone}-500`), so a word that touches an expression is left out.
 */
function wordsOf(text: string, followsExpression: boolean, precedesExpression: boolean): string[] {
    const words = text.split(/\s+/);
    const startsInsideWord = followsExpression && !/^\s/.test(text);
    if (startsInsideWord) {
        words.shift();
    }
    const endsInsideWord = precedesExpression && !/\s$/.test(text);
    if (endsInsideWord) {
        words.pop();
    }
    return words
        .map((word) => word.replace(EDGE_PUNCTUATION, ''))
        .filter((word) => word.length > 0 && !word.includes('$'));
}

function literalWords(node: ts.Node): string[] | undefined {
    const isWholeString = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
    if (isWholeString) {
        return wordsOf(node.text, false, false);
    }
    if (ts.isTemplateHead(node)) {
        return wordsOf(node.text, false, true);
    }
    if (ts.isTemplateMiddle(node)) {
        return wordsOf(node.text, true, true);
    }
    if (ts.isTemplateTail(node)) {
        return wordsOf(node.text, true, false);
    }
    return undefined;
}

function namesClasses(name: ts.Node): boolean {
    const hasText = ts.isIdentifier(name) || ts.isStringLiteral(name);
    if (!hasText) {
        return false;
    }
    return CLASS_HOLDER_NAME.test(name.text);
}

function callsClassHelper(call: ts.CallExpression): boolean {
    const callee = call.expression;
    return ts.isIdentifier(callee) && CLASS_HELPERS.has(callee.text);
}

function isArgumentOf(call: ts.CallExpression, node: ts.Node): boolean {
    return call.arguments.some((argument) => argument === node);
}

function isNamedBinding(
    node: ts.Node,
): node is ts.VariableDeclaration | ts.PropertyAssignment | ts.PropertyDeclaration {
    return (
        ts.isVariableDeclaration(node) ||
        ts.isPropertyAssignment(node) ||
        ts.isPropertyDeclaration(node)
    );
}

/**
 * Whether a string sits where only classes go: a `className`-like prop, an argument of
 * `cn()` and its kin, or the value of a binding named for classes. The search stops at the
 * first call or statement block, so `t('key')` or a function body says nothing.
 */
function isClassContext(node: ts.Node): boolean {
    let child = node;
    for (let current = node.parent; current !== undefined; current = current.parent) {
        if (ts.isJsxAttribute(current)) {
            return namesClasses(current.name);
        }
        if (ts.isCallExpression(current) && isArgumentOf(current, child)) {
            return callsClassHelper(current);
        }
        if (isNamedBinding(current) && namesClasses(current.name)) {
            return true;
        }
        if (ts.isBlock(current) || ts.isSourceFile(current)) {
            return false;
        }
        child = current;
    }
    return false;
}

function scriptKindOf(fileName: string): ts.ScriptKind {
    if (fileName.endsWith('.tsx')) {
        return ts.ScriptKind.TSX;
    }
    return ts.ScriptKind.TS;
}

/** Every string and template part of a source file, comments left out. */
function classStringsIn(source: string, fileName: string): ClassString[] {
    const file = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
        scriptKindOf(fileName),
    );
    const strings: ClassString[] = [];
    const visit = (node: ts.Node): void => {
        const tokens = literalWords(node);
        if (tokens !== undefined && tokens.length > 0) {
            const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
            strings.push({
                tokens,
                where: `${fileName}:${line}`,
                inClassContext: isClassContext(node),
            });
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return strings;
}

function appClassStrings(): ClassString[] {
    return sourceFiles(SOURCE_ROOT).flatMap((file) => {
        const where = relative(WEB_ROOT, file).replace(/\\/g, '/');
        return classStringsIn(readFileSync(file, 'utf8'), where);
    });
}

/**
 * A string worth building: one with a colour-shaped word that sits in a class position,
 * carries a variant, or stands in a list of words.
 */
function mayBeClassList(string: ClassString): boolean {
    const hasColour = string.tokens.some(isColourUtility);
    const isMarked = string.tokens.some(hasVariantOrModifier);
    const isPlaced = string.inClassContext || isMarked || string.tokens.length > 1;
    return hasColour && isPlaced;
}

/**
 * Prose ("Paste a text-only version") has words Tailwind does not know around its
 * colour-shaped ones; a class list is mostly classes.
 */
function isMostlyClasses(tokens: string[], built: Set<string>): boolean {
    const others = tokens.filter((token) => !isColourUtility(token));
    const known = others.filter((token) => built.has(token) || MARKER_CLASSES.has(token));
    return known.length * 2 >= others.length;
}

/**
 * A lone word outside a class position (`'text-only'`, `'from-source'`) is usually an id,
 * not a class, so it is only read when it carries a variant or an opacity.
 */
function readsAsClassList(string: ClassString, built: Set<string>): boolean {
    const isMarked = string.tokens.some(hasVariantOrModifier);
    if (string.inClassContext || isMarked) {
        return true;
    }
    if (string.tokens.length < 2) {
        return false;
    }
    return isMostlyClasses(string.tokens, built);
}

function colourUsesIn(strings: ClassString[], built: Set<string>): ClassUse[] {
    return strings
        .filter((string) => readsAsClassList(string, built))
        .flatMap((string) =>
            string.tokens.filter(isColourUtility).map((token) => ({ token, where: string.where })),
        );
}

function packageJsonPath(packageName: string, fromDir: string): string {
    let dir = fromDir;
    for (;;) {
        const candidate = join(dir, 'node_modules', packageName, 'package.json');
        try {
            statSync(candidate);
            return candidate;
        } catch {
            const parent = dirname(dir);
            if (parent === dir) {
                throw new Error(`Cannot find ${packageName} from ${fromDir}`);
            }
            dir = parent;
        }
    }
}

interface PackageManifest {
    style?: string;
    exports?: Record<string, string | { style?: string; default?: string }>;
}

function rootStylesheet(manifest: PackageManifest): string {
    const target = manifest.exports?.['.'];
    if (typeof target === 'string') {
        return target;
    }
    return target?.style ?? manifest.style ?? 'index.css';
}

function subpathStylesheet(manifest: PackageManifest, subpath: string): string {
    const target = manifest.exports?.[`.${subpath}`];
    if (typeof target === 'string') {
        return target;
    }
    return target?.style ?? target?.default ?? subpath;
}

/** Resolves `@import 'pkg'` and `@import 'pkg/file.css'` the way the CSS build does. */
function stylesheetPath(id: string, base: string): string {
    if (id.startsWith('.')) {
        return resolve(base, id);
    }
    const segments = id.split('/');
    const isScoped = id.startsWith('@');
    const packageName = segments.slice(0, isScoped ? 2 : 1).join('/');
    const subpath = id.slice(packageName.length);
    const manifestPath = packageJsonPath(packageName, base);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest;
    let target = rootStylesheet(manifest);
    if (subpath) {
        target = subpathStylesheet(manifest, subpath);
    }
    return resolve(dirname(manifestPath), target.replace(/^\//, ''));
}

/** Every class name a selector in `css` matches, unescaped (`.dark\\:bg-x` → `dark:bg-x`). */
function classNamesIn(css: string): Set<string> {
    const names = new Set<string>();
    for (const match of css.matchAll(/\.((?:\\.|[a-zA-Z0-9_-])+)/g)) {
        names.add(match[1].replace(/\\(.)/g, '$1'));
    }
    return names;
}

async function buildClasses(tokens: string[]): Promise<string> {
    const compiler = await compile(readFileSync(GLOBALS_CSS, 'utf8'), {
        base: dirname(GLOBALS_CSS),
        async loadStylesheet(id, base) {
            const path = stylesheetPath(id, base);
            return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
        },
        async loadModule(id, base) {
            const load = createRequire(join(base, 'noop.js'));
            const path = load.resolve(id);
            return { path, base: dirname(path), module: load(id) };
        },
    });
    return compiler.build(tokens);
}

async function builtClassNames(strings: ClassString[]): Promise<Set<string>> {
    const tokens = new Set(strings.filter(mayBeClassList).flatMap((string) => string.tokens));
    return classNamesIn(await buildClasses([...tokens]));
}

describe('theme colour classes', () => {
    it('reads one class inside cn() and in a binding named for classes', () => {
        const source = [
            "const TONE_CLASSES = { failed: 'text-warning' };",
            "const trackClass = on ? 'bg-primary' : 'bg-gray-300';",
            "const line = cn('text-xs', failed ? 'text-danger' : 'text-text-muted');",
            'const tile = <p className="text-error" />;',
        ].join('\n');
        const tokens = classStringsIn(source, 'example.tsx')
            .filter((string) => string.inClassContext)
            .flatMap((string) => string.tokens);
        expect(tokens).toEqual([
            'text-warning',
            'bg-primary',
            'bg-gray-300',
            'text-xs',
            'text-danger',
            'text-text-muted',
            'text-error',
        ]);
    });

    it('leaves ids, translation keys, comments and prose alone', async () => {
        const source = [
            "// it's 'text-only' and that's 'from-scratch'",
            "const id = 'text-preview';",
            "const label = t('text-node');",
            "const hint = 'Paste a text-only version, or start from-scratch';",
            "const note = 'up-to-date, then move it to-do';",
        ].join('\n');
        const strings = classStringsIn(source, 'example.tsx');
        const built = await builtClassNames(strings);
        expect(colourUsesIn(strings, built)).toEqual([]);
    });

    it('reads a class list wherever it is written', async () => {
        const source = [
            "const base = 'bg-surface-secondary rounded-md px-2';",
            "const row = 'group text-danger';",
            "const tint = 'dark:bg-danger/10';",
        ].join('\n');
        const strings = classStringsIn(source, 'example.ts');
        const built = await builtClassNames(strings);
        const tokens = colourUsesIn(strings, built).map((use) => use.token);
        expect(tokens).toEqual(['bg-surface-secondary', 'text-danger', 'dark:bg-danger/10']);
    });

    it('builds every colour class a component uses from a colour the theme defines', async () => {
        const strings = appClassStrings();
        const built = await builtClassNames(strings);
        const uses = colourUsesIn(strings, built);
        const utilities = new Set(uses.map((use) => utilityOf(use.token)));
        expect(utilities).toContain('bg-surface-secondary');
        expect(utilities).toContain('text-danger');
        const undefinedColours = uses
            .filter((use) => !built.has(use.token))
            .map((use) => `${use.token}  ${use.where}`);
        expect(undefinedColours).toEqual([]);
    });
});
