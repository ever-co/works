// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * When the API does not answer a POST, the person is asked to check whether their change is
 * there. That is wrong for a POST that only reads, asks or sends a message, so such a call says
 * `changesNothing`.
 *
 * This test looks at each POST whose address ends in a word for reading. It has to say
 * `changesNothing`, or stand here with what it changes.
 */
const CHANGES_ALTHOUGH_ITS_NAME_READS: Record<string, string> = {
    '/auth/verify-email': 'confirms the address',
    '/deploy/works/:x/domains/:x/verify': 'can confirm the domain at the host',
    '/inbound-triggers/:x/test-fire': 'creates a Task',
    '/me/work-proposals/refresh': 'starts a search for new proposals',
    '/organizations/:x/teams': 'creates a team',
    '/works/:x/app-target/check': 'saves the access to the cluster',
    '/works/:x/check-item-health': 'stores the state of the item',
    '/works/:x/source/refresh': 'follows a repository that was renamed or moved',
};

const READING_WORDS =
    /^(?:get|analy[sz]e|ask|capture|check|consultation|extract|health|inspect|lookup|preflight|preview|refresh|rescan|reveal|search|teams|test|validate|verification|verify|[a-z-]+-(?:check|details|preview|verification))(?:-|$)/;

const SOURCE = resolve(__dirname, '../..');
const FOLDERS = ['lib/api', 'lib/ai', 'app/actions'];
const CALLS = ['serverFetch', 'serverMutation'];

interface PostCall {
    address: string;
    changesNothing: boolean;
}

function propertyText(options: ts.Node | undefined, name: string, file: ts.SourceFile) {
    if (!options || !ts.isObjectLiteralExpression(options)) return undefined;

    const property = options.properties.find((entry) => entry.name?.getText(file) === name);
    if (!property || !ts.isPropertyAssignment(property)) return undefined;
    return property.initializer.getText(file);
}

/** The fixed text of an address: `/works/${id}/lookup` becomes `/works/:x/lookup`. */
function addressOf(expression: string): string {
    return expression.replace(/\$\{[^}]*\}/g, ':x').replace(/['"`]/g, '');
}

function postCalls(name: string, source: string): PostCall[] {
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
    const found: PostCall[] = [];

    const visit = (node: ts.Node) => {
        ts.forEachChild(node, visit);
        if (!ts.isCallExpression(node)) return;

        const called = node.expression.getText(file);
        if (!CALLS.includes(called)) return;

        const isMutation = called === 'serverMutation';
        const options = isMutation ? node.arguments[0] : node.arguments[1];
        const method = propertyText(options, 'method', file);
        const isPost = method === "'POST'" || (isMutation && method === undefined);
        if (!isPost) return;

        const address = isMutation
            ? propertyText(options, 'endpoint', file)
            : node.arguments[0].getText(file);
        const mark = propertyText(options, 'changesNothing', file);
        found.push({ address: addressOf(address ?? ''), changesNothing: mark !== undefined });
    };

    visit(file);
    return found;
}

function soundsLikeReading(address: string): boolean {
    const lastWord = address.split('/').at(-1) ?? '';
    return READING_WORDS.test(lastWord);
}

function allPostCalls(): PostCall[] {
    return FOLDERS.flatMap((folder) =>
        readdirSync(resolve(SOURCE, folder), { recursive: true, encoding: 'utf8' })
            .filter((path) => /\.tsx?$/.test(path) && !/\.spec\.|__tests__/.test(path))
            .flatMap((path) => {
                const source = readFileSync(resolve(SOURCE, folder, path), 'utf8');
                if (!CALLS.some((call) => source.includes(call))) return [];
                return postCalls(path, source);
            }),
    );
}

describe('requests that only read', () => {
    it('finds the address, the method and the mark of a call', () => {
        const source = [
            "serverMutation({ endpoint: `/works/${id}/lookup`, method: 'POST', changesNothing: true });",
            "serverMutation({ endpoint: '/works/analyze' });",
            "serverFetch('/kb/search', { method: 'POST' });",
            "serverFetch('/works', { method: 'GET' });",
            "serverMutation({ endpoint: '/works/1', method: 'DELETE' });",
        ].join('\n');

        expect(postCalls('sample.ts', source)).toEqual([
            { address: '/works/:x/lookup', changesNothing: true },
            { address: '/works/analyze', changesNothing: false },
            { address: '/kb/search', changesNothing: false },
        ]);
    });

    it('do not ask the person to check for a change', { timeout: 120_000 }, () => {
        const calls = allPostCalls();
        expect(calls.length).toBeGreaterThan(200);

        const undecided = calls
            .filter((call) => soundsLikeReading(call.address) && !call.changesNothing)
            .map((call) => call.address)
            .filter((address) => !(address in CHANGES_ALTHOUGH_ITS_NAME_READS));

        expect(
            undecided,
            'Say `changesNothing: true` in these calls, or add them to the list above with what they change.',
        ).toEqual([]);
    });
});
