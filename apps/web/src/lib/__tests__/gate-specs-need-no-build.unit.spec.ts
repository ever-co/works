import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOURCE_ALIASES } from '../../../vitest.source-aliases';

const WEB_ROOT = path.resolve(__dirname, '../../..');
const WORKFLOWS = path.resolve(WEB_ROOT, '../../.github/workflows');
const GATES = ['ci.yml', 'promotion-gate.yml'];
const GATE_RUN = /--filter ever-works-web exec vitest run([\s\S]*?)\n\s*\n/g;
const SPEC_PATH = /src\/\S+\.unit\.spec\.tsx?/g;
const RUNTIME_IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
const FILE_ENDINGS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

function specsOfGate(workflow: string): string[] {
    const text = readFileSync(path.join(WORKFLOWS, workflow), 'utf8').replace(/\r\n/g, '\n');
    const runs = [...text.matchAll(GATE_RUN)];
    return runs.flatMap((run) => run[1].match(SPEC_PATH) ?? []);
}

function localFile(from: string, specifier: string): string | undefined {
    let base: string | undefined;
    if (specifier.startsWith('@/')) {
        base = path.join(WEB_ROOT, 'src', specifier.slice(2));
    }
    if (specifier.startsWith('.')) {
        base = path.resolve(path.dirname(from), specifier);
    }
    if (!base) {
        return undefined;
    }
    const candidates = FILE_ENDINGS.map((ending) => `${base}${ending}`);
    return candidates.find((file) => path.extname(file) !== '' && existsSync(file));
}

/** Every workspace package that a spec loads, directly or through the files it imports. */
function workspacePackagesOf(spec: string): string[] {
    const found = new Set<string>();
    const seen = new Set<string>();
    const waiting = [path.join(WEB_ROOT, spec)];
    while (waiting.length > 0) {
        const file = waiting.pop() as string;
        if (seen.has(file)) {
            continue;
        }
        seen.add(file);
        for (const [, specifier] of readFileSync(file, 'utf8').matchAll(RUNTIME_IMPORT)) {
            if (specifier.startsWith('@ever-works/')) {
                found.add(specifier);
            }
            const next = localFile(file, specifier);
            if (next) {
                waiting.push(next);
            }
        }
    }
    return [...found];
}

describe('the specs the gates run before any package is built', () => {
    it.each(GATES)('%s names its web specs', (workflow) => {
        expect(specsOfGate(workflow)).toContain('src/lib/markdown/markdown-excerpt.unit.spec.ts');
    });

    it.each(GATES)('%s runs only specs that load workspace packages from source', (workflow) => {
        const needed = specsOfGate(workflow).flatMap(workspacePackagesOf);
        expect(needed).toContain('@ever-works/contracts/domain');
        for (const name of needed) {
            expect(Object.keys(SOURCE_ALIASES)).toContain(name);
        }
    });

    it('points every alias at a file that exists', () => {
        for (const file of Object.values(SOURCE_ALIASES)) {
            expect(existsSync(file)).toBe(true);
        }
    });
});
