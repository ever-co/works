// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webpack } from 'next/dist/compiled/webpack/webpack';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { withPagesFirst } from './page-owners-first';

const CHAT = 'app/api/chat/route';
const ITEMS = 'app/[locale]/(dashboard)/works/[id]/items/page';
const WORKS = 'app/[locale]/(dashboard)/works/page';
const UPDATE_ITEM = '40aa';

/** As Next writes it: the chat route first, although two pages own the action as well. */
const list = {
    node: {
        [UPDATE_ITEM]: {
            workers: {
                [CHAT]: { moduleId: 1, async: false },
                [ITEMS]: { moduleId: 2, async: false },
                [WORKS]: { moduleId: 3, async: false },
            },
            exportedName: 'updateItem',
        },
    },
    edge: {},
    encryptionKey: 'key',
};

describe('withPagesFirst', () => {
    it('puts the pages in front of the API route and keeps everything else', () => {
        const sorted = withPagesFirst(list);

        expect(Object.keys(sorted.node[UPDATE_ITEM].workers)).toEqual([ITEMS, WORKS, CHAT]);
        expect(sorted).toEqual(list);
    });

    it('leaves an action alone that only an API route owns', () => {
        const only = { node: { '40bb': { workers: { [CHAT]: 1 } } } };

        expect(withPagesFirst(only)).toEqual(only);
    });

    it.each([
        ['node', { node: [] }],
        ['node', {}],
        ['node.40bb.workers', { node: { '40bb': { workers: [CHAT, ITEMS] } } }],
        ['node.40bb.workers', { node: { '40bb': {} } }],
    ])('stops the build when "%s" is not an object any more', (name, changed) => {
        expect(() => withPagesFirst(changed as never)).toThrow(`"${name}" is not an object`);
    });
});

describe('the build of the web app', () => {
    let folder: string;

    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'page-owners-first-'));
        writeFileSync(join(folder, 'entry.js'), 'module.exports = 1;');
    });
    afterEach(() => rmSync(folder, { recursive: true, force: true }));

    /** Runs our config on a build in which a stand-in for Next writes the list. */
    async function build(listFile: string): Promise<string[]> {
        const next = {
            apply(compiler: any) {
                compiler.hooks.thisCompilation.tap('Next', (compilation: any) => {
                    const stage = webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_HASH;
                    compilation.hooks.processAssets.tap({ name: 'Next', stage }, () => {
                        const written = new webpack.sources.RawSource(JSON.stringify(list));
                        compilation.emitAsset(listFile, written);
                    });
                });
            },
        };
        const output = join(folder, 'server', 'chunks');
        const config = {
            mode: 'none',
            context: folder,
            entry: './entry.js',
            output: { path: output },
            resolve: {},
            module: { rules: [] },
            plugins: [next],
        };
        const context = { isServer: true, webpack, dev: false, defaultLoaders: {} };
        const configured = nextConfig.webpack?.(config, context as never);
        await new Promise<void>((resolve, reject) => {
            webpack(configured, (error: Error | null) => (error ? reject(error) : resolve()));
        });
        const result = JSON.parse(readFileSync(join(output, listFile), 'utf8'));
        return Object.keys(result.node[UPDATE_ITEM].workers);
    }

    it('hands an action to a page before an API route', async () => {
        expect(await build('../server-reference-manifest.json')).toEqual([ITEMS, WORKS, CHAT]);
    });

    it('does so when the edge build writes the list again', async () => {
        expect(await build('server-reference-manifest.json')).toEqual([ITEMS, WORKS, CHAT]);
    });
});
