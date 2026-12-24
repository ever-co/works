// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * A page asks the web app's own routes under `app/api`, and nothing forwards an address that has
 * none: the button behind it answers 404 on every click. This check finds each `/api/...` address
 * written in the code of the pages and looks for its route.
 */
const SOURCE = join(__dirname, '..', '..');
const ROUTES = join(SOURCE, 'app', 'api');

/** Lists addresses of the platform's own API for the tools of the chat. No page asks for them. */
const CHAT_TOOLS = join(SOURCE, 'lib', 'ai', 'tools');

/** Addresses without a route that were there when the check arrived. Remove one with its fix. */
const KNOWN_MISSING = ['/api/admin/plugins/allowlist', '/api/admin/plugins/allowlist/*'];

/** Stands for a value that is only known at run time. */
const VALUE = '*';

function filesBelow(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = join(folder, entry.name);
        return entry.isDirectory() ? filesBelow(path) : [path];
    });
}

function nameOf(path: string): string {
    return relative(SOURCE, path).split(sep).join('/');
}

function writtenText(node: ts.Node): string | null {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (!ts.isTemplateExpression(node)) return null;
    const rest = node.templateSpans.map((span) => VALUE + span.literal.text);
    return node.head.text + rest.join('');
}

function isExampleInField(node: ts.Node): boolean {
    const { parent } = node;
    return ts.isJsxAttribute(parent) && parent.name.getText() === 'placeholder';
}

/** Every `/api/...` address in the code, without its query. */
function addressesIn(source: string, name: string): string[] {
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const visit = (node: ts.Node) => {
        const text = writtenText(node);
        if (text?.startsWith('/api/') && !isExampleInField(node)) {
            found.push(text.split('?')[0].replace(/\/$/, ''));
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
}

function isPartOfRoute(part: string, routePart: string | undefined): boolean {
    if (routePart === undefined) return false;
    if (routePart.startsWith('[')) return true;
    return part.includes(VALUE) || part === routePart;
}

/** An address may also be the beginning of a route: some helpers add the last part themselves. */
function leadsTo(address: string, route: string): boolean {
    const routeParts = route.split('/');
    const restAt = routeParts.findIndex((part) => part.startsWith('[...'));
    return address.split('/').every((part, index) => {
        if (restAt !== -1 && index >= restAt) return true;
        return isPartOfRoute(part, routeParts[index]);
    });
}

function routes(): string[] {
    return filesBelow(ROUTES)
        .filter((path) => /[\\/]route\.tsx?$/.test(path))
        .map((path) => `/${nameOf(join(path, '..')).replace(/^app\//, '')}`);
}

function isCodeOfPages(path: string): boolean {
    if (!/\.tsx?$/.test(path) || /\.(spec|test)\.tsx?$/.test(path)) return false;
    return !path.startsWith(ROUTES + sep) && !path.startsWith(CHAT_TOOLS + sep);
}

let missing: Map<string, string> | null = null;

/** Each address without a route, with the file that asks for it. Read once for both checks below. */
function addressesWithoutRoute(): Map<string, string> {
    if (missing) return missing;
    missing = new Map();
    const known = routes();
    for (const path of filesBelow(SOURCE).filter(isCodeOfPages)) {
        const source = readFileSync(path, 'utf8');
        if (!source.includes('/api/')) continue;
        for (const address of addressesIn(source, nameOf(path))) {
            const hasRoute = known.some((route) => leadsTo(address, route));
            if (!hasRoute) missing.set(address, nameOf(path));
        }
    }
    return missing;
}

describe('addressesIn', () => {
    it('reads plain and composed addresses, and leaves comments and examples alone', () => {
        const source = [
            "fetch('/api/uploads?kind=image');",
            'fetch(`/api/works/${encodeURIComponent(id)}/kb/documents/${doc.id}/restore`);',
            "// fetch('/api/in-a-comment')",
            '<input placeholder="/api/example" />;',
        ].join('\n');
        expect(addressesIn(source, 'page.tsx')).toEqual([
            '/api/uploads',
            '/api/works/*/kb/documents/*/restore',
        ]);
    });
});

describe('leadsTo', () => {
    const route = '/api/works/[id]/kb/documents/[docId]/lock';

    it('takes the route itself and its beginning', () => {
        expect(leadsTo('/api/works/*/kb/documents/*/lock', route)).toBe(true);
        expect(leadsTo('/api/works/*/kb/documents/*/*', route)).toBe(true);
        expect(leadsTo('/api/works/*/kb', route)).toBe(true);
        expect(leadsTo('/api/works/*/kb/a/b/c', '/api/works/[id]/kb/[...path]')).toBe(true);
    });

    it('refuses another last part, and an address that goes on', () => {
        expect(leadsTo('/api/works/*/kb/documents/*/restore', route)).toBe(false);
        expect(leadsTo('/api/works/*/kb/documents/*/lock/now', route)).toBe(false);
    });
});

describe('addresses the pages ask for', () => {
    it('all have a route in the web app', () => {
        const unknown = [...addressesWithoutRoute()].filter(
            ([address]) => !KNOWN_MISSING.includes(address),
        );
        expect(unknown).toEqual([]);
    });

    it('lists no address as missing that has a route by now', () => {
        const fixed = KNOWN_MISSING.filter((address) => !addressesWithoutRoute().has(address));
        expect(fixed).toEqual([]);
    });
});
