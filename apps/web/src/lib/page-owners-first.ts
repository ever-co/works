import { SERVER_REFERENCE_MANIFEST } from 'next/dist/shared/lib/constants';
import type { WebpackConfigContext } from 'next/dist/server/config-shared';

type Webpack = WebpackConfigContext['webpack'];

/** The few parts of webpack used here: Next ships it without types. */
interface Compilation {
    getAsset(file: string): { source: { source(): string | Buffer } } | undefined;
    updateAsset(file: string, content: unknown): void;
    hooks: {
        processAssets: { tap(options: { name: string; stage: number }, run: () => void): void };
    };
}

interface Compiler {
    hooks: {
        thisCompilation: { tap(name: string, run: (compilation: Compilation) => void): void };
    };
}

interface ServerAction {
    /** The pages and routes that own the action. Next hands a call from elsewhere to the first. */
    workers: Record<string, unknown>;
}

interface ServerActionList {
    node: Record<string, ServerAction>;
}

/** Next's server build writes the list one folder above its chunks, its edge build beside them. */
const LIST_FILES = [`../${SERVER_REFERENCE_MANIFEST}.json`, `${SERVER_REFERENCE_MANIFEST}.json`];

function isRouteHandler(owner: string): boolean {
    return owner.endsWith('/route');
}

/** An array would pass as an object below, and the app would start with a list it cannot read. */
function assertPlainObject(value: unknown, name: string): void {
    const isPlainObject = Object.prototype.toString.call(value) === '[object Object]';
    if (isPlainObject) return;
    throw new Error(
        `Next.js changed its list of Server Actions: "${name}" is not an object. ` +
            'Adapt src/lib/page-owners-first.ts to the new form.',
    );
}

export function withPagesFirst(list: ServerActionList): ServerActionList {
    assertPlainObject(list.node, 'node');
    const node = Object.entries(list.node).map(([id, action]) => {
        assertPlainObject(action.workers, `node.${id}.workers`);
        const owners = Object.entries(action.workers);
        const pages = owners.filter(([owner]) => !isRouteHandler(owner));
        const routes = owners.filter(([owner]) => isRouteHandler(owner));
        return [id, { ...action, workers: Object.fromEntries([...pages, ...routes]) }];
    });
    return { ...list, node: Object.fromEntries(node) };
}

/**
 * Puts the pages in front of the API routes in Next's list of Server Actions.
 *
 * Next hands a call that the page of its address does not own to the first owner in that list. An
 * API route can be the first (the chat's tools import many actions), and a route handler does not
 * run actions: the call is lost.
 */
export function pageOwnersFirst(webpack: Webpack) {
    const name = 'PageOwnersFirst';
    return {
        apply(compiler: Compiler) {
            compiler.hooks.thisCompilation.tap(name, (compilation) => {
                const afterNextWroteTheList =
                    webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_TRANSFER;
                const putPagesFirst = (file: string) => {
                    const written = compilation.getAsset(file);
                    if (!written) return;
                    const list = withPagesFirst(JSON.parse(written.source.source().toString()));
                    compilation.updateAsset(
                        file,
                        new webpack.sources.RawSource(JSON.stringify(list)),
                    );
                };
                compilation.hooks.processAssets.tap({ name, stage: afterNextWroteTheList }, () =>
                    LIST_FILES.forEach(putPagesFirst),
                );
            });
        },
    };
}
