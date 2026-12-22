// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

// Tailwind draws nothing for a colour class whose colour the theme does not define
// (`bg-surface-hover` without `--color-surface-hover`), and nothing warns. This builds every
// class string of the web app with the app's own globals.css, so the theme is the only list.

const WEB_ROOT = process.cwd();
const SOURCE_ROOT = resolve(WEB_ROOT, 'src');
const GLOBALS_CSS = resolve(SOURCE_ROOT, 'app/[locale]/globals.css');

// Tailwind's utilities that take a colour. A class with one of these roots and a plain name
// after it (`text-sm`, `bg-danger/10`) must produce CSS; `text-[13px]` and `bg-[#fff]` are
// arbitrary values and need no theme entry.
const COLOUR_UTILITY =
    /^-?(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|divide|fill|stroke|from|via|to|accent|caret|decoration|placeholder|shadow|inset-shadow|inset-ring)-[a-z][a-z0-9-]*(?:\/[0-9]+)?$/;

const STRING_LITERAL = /'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g;
const EDGE_PUNCTUATION = /^[`'"{}(),?]+|[`'"{}(),?]+$/g;

interface ClassUse {
    token: string;
    utility: string;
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

function hasVariantOrModifier(token: string): boolean {
    return token.includes(':') || token.includes('/');
}

function followsClassName(text: string, index: number): boolean {
    const before = text.slice(Math.max(0, index - 14), index);
    return /className=\{?\s*$/.test(before);
}

/**
 * A lone word outside `className` (`'text-only'`, `'from-source'`) is usually an id, not a
 * class, so it is only read when it carries a variant or an opacity, or sits in a list.
 */
function readsAsClassList(tokens: string[], text: string, index: number): boolean {
    const isList = tokens.length > 1;
    const isMarked = tokens.some(hasVariantOrModifier);
    return isList || isMarked || followsClassName(text, index);
}

function colourClassUses(): ClassUse[] {
    const uses: ClassUse[] = [];
    for (const file of sourceFiles(SOURCE_ROOT)) {
        const text = readFileSync(file, 'utf8');
        const where = relative(WEB_ROOT, file).replace(/\\/g, '/');
        for (const match of text.matchAll(STRING_LITERAL)) {
            const body = match[1] ?? match[2] ?? match[3] ?? '';
            const tokens = body
                .split(/\s+/)
                .map((token) => token.replace(EDGE_PUNCTUATION, ''))
                .filter((token) => token.length > 0 && !token.includes('$'));
            const index = match.index ?? 0;
            if (!readsAsClassList(tokens, text, index)) {
                continue;
            }
            const line = text.slice(0, index).split('\n').length;
            for (const token of tokens) {
                const utility = utilityOf(token);
                if (COLOUR_UTILITY.test(utility)) {
                    uses.push({ token, utility, where: `${where}:${line}` });
                }
            }
        }
    }
    return uses;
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

describe('theme colour classes', () => {
    it('finds the class strings it checks', () => {
        const utilities = new Set(colourClassUses().map((use) => use.utility));
        expect(utilities).toContain('bg-surface-secondary');
        expect(utilities).toContain('text-danger');
    });

    it('builds every colour class a component uses from a colour the theme defines', async () => {
        const uses = colourClassUses();
        const tokens = [...new Set(uses.map((use) => use.token))];
        const built = classNamesIn(await buildClasses(tokens));
        const undefinedColours = uses
            .filter((use) => !built.has(use.token))
            .map((use) => `${use.token}  ${use.where}`);
        expect(undefinedColours).toEqual([]);
    });
});
