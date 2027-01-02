import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { describeRequest, reviewDocuments } from './rights';
import { parseDocument, stringify, visit } from 'yaml';
import { checkDocument, readDocument, type AppDocument } from '@ever-works/contracts/app-spec';
import { AppError, usage, type AppResult } from './output';
import { createWithOne, isOneStarter, oneStarters } from './one';

export function appName(input: string): string {
    if (
        !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(input) ||
        input.length > 63 ||
        /^(con|nul|prn|aux|com[1-9]|lpt[1-9])$/i.test(input)
    )
        usage(
            'Use up to 63 lowercase letters, digits and single hyphens, beginning with a letter.',
        );
    return input;
}

function checked(value: unknown): AppDocument {
    const issues = checkDocument(value).filter((issue) => issue.level === 'error');
    const doc = readDocument(value);
    if (!doc || issues.length || doc.kind !== 'app') {
        throw new AppError(
            'invalid_spec',
            'Check the App fields in .works/works.yml.',
            1,
            issues.map(({ code, path }) => ({ code, path })),
        );
    }
    return doc;
}

export async function readApp(root: string) {
    return readFileDocument(join(root, '.works', 'works.yml'));
}

async function readFileDocument(file: string) {
    try {
        const directory = await lstat(dirname(file));
        const stat = await lstat(file);
        if (!directory.isDirectory() || !stat.isFile() || stat.size > 262144) throw new Error();
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file));
        const doc = parseDocument(raw, { schema: 'core', uniqueKeys: true, stringKeys: false });
        if (doc.errors.length || doc.warnings.length || /\r(?!\n)/.test(raw)) throw new Error();
        // Keep the CLI reader a safe subset. Local files cannot expand aliases or execute tags.
        visit(doc, {
            Alias() {
                throw new Error();
            },
            Node(_, node, path) {
                if (node.tag || path.length > 32) throw new Error();
            },
        });
        return checked(doc.toJS({ maxAliasCount: 0 }));
    } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError(
            'invalid_manifest',
            'Expected one UTF-8 .works/works.yml (up to 256 KiB) without aliases, custom tags or links.',
        );
    }
}

interface StarterOptions {
    starter?: string;
    public?: boolean;
    port?: string;
    dir?: string;
}

export function portNumber(value: string): number {
    if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535)
        usage('Use a port between 1 and 65535.');
    return Number(value);
}

function starter(name: string, options: StarterOptions): AppDocument {
    const type = options.starter ?? 'small';
    if (!['small', 'static'].includes(type))
        usage('Choose --starter small or static. See works apps new --help for One starters.');
    const isStatic = type === 'static';
    if (!isStatic && options.public) usage('Only a static starter accepts --public.');
    if (isStatic && options.port) usage('Set the port on apps dev for a static App.');
    const spec = isStatic
        ? {
              kind: 'app',
              appSpecVersion: 2,
              display: { name },
              build: { strategy: 'auto' },
              runtime: { form: 'static', static: { dir: 'public', notFound: '404' } },
              access: { default: options.public ? 'public' : 'members' },
          }
        : {
              source: { relation: 'link' },
              build: { strategy: 'dockerfile', dockerfile: 'Dockerfile' },
              components: [{ name: 'web', role: 'web', port: portNumber(options.port ?? '3000') }],
          };
    return checked({ version: 2, kind: 'app', name, spec });
}

async function writeManifest(root: string, doc: AppDocument) {
    const dir = join(root, '.works');
    try {
        await mkdir(dir).catch((e: NodeJS.ErrnoException) => {
            if (e.code !== 'EEXIST') throw e;
        });
        if (!(await lstat(dir)).isDirectory()) throw new Error();
        await writeFile(join(dir, 'works.yml'), stringify(doc), { flag: 'wx' });
    } catch {
        throw new AppError(
            'manifest_not_written',
            'Use a writable .works directory without an existing works.yml or links.',
        );
    }
}

export async function initApp(
    name: string | undefined,
    options: StarterOptions,
    root = process.cwd(),
): Promise<AppResult> {
    const doc = starter(appName(name ?? basename(root)), options);
    const expected = doc.spec.runtime ? 'public/index.html' : 'Dockerfile';
    if (!(await lstat(join(root, expected)).catch(() => null))?.isFile())
        usage('Expected ' + expected + ' in the project. Choose --starter static or small.');
    await writeManifest(root, doc);
    return {
        data: { name: doc.name, file: '.works/works.yml' },
        message: 'Added .works/works.yml',
        next: 'works apps check',
    };
}

// The container serves the same static files as the preview. No project install or lifecycle script.
const SERVER = [
    "import { createServer } from 'node:http';",
    "import { readFile } from 'node:fs/promises';",
    "import { extname } from 'node:path';",
    "const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };",
    'createServer(async (req, res) => {',
    "    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();",
    "    const path = req.url.split('?')[0];",
    "    const file = path === '/' ? '/index.html' : path;",
    '    if (!/^([/][a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+$/.test(file)) return res.writeHead(404).end();',
    '    try {',
    "        const content = await readFile(new URL('./public' + file, import.meta.url));",
    "        res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(content);",
    '    } catch { res.writeHead(404).end(); }',
    "}).listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '127.0.0.1');",
    '',
].join('\n');

export async function newApp(
    input: string,
    options: StarterOptions,
    parent = process.cwd(),
): Promise<AppResult> {
    const name = appName(input);
    const root = resolve(parent, name);
    const template = options.starter;
    if (isOneStarter(template)) {
        if (options.public) usage('One starters require private access in Works.');
        if (name.length > 32) usage('Use up to 32 characters for a One App name.');
        const form = oneStarters[template];
        await createWithOne(parent, name, template);
        const created = await readApp(root);
        if (
            created.name !== name ||
            created.spec.runtime?.form !== form ||
            created.spec.appSpecVersion !== 2 ||
            (created.spec.access?.default ?? 'members') !== 'members' ||
            created.spec.access?.publicRoutes?.length
        )
            throw new AppError(
                'unexpected_starter',
                'Check the generated private App document before continuing.',
            );
        return {
            data: { name, root, starter: template, runtime: 'one' },
            message:
                form === 'container'
                    ? 'Created ' + name + '. See README.md for PostgreSQL and gateway setup.'
                    : 'Created ' + name,
            next:
                'cd ' +
                name +
                (form === 'container'
                    ? ' && works apps check --rights'
                    : ' && works apps dev --via one'),
        };
    }
    const doc = starter(name, options);
    try {
        await mkdir(root);
    } catch {
        throw new AppError(
            'directory_unavailable',
            'Choose a new directory name. Existing folders are never reused.',
        );
    }
    await mkdir(join(root, 'public'));
    const files: Record<string, string> = {
        'public/index.html':
            '<!doctype html>\n<html lang="en"><meta charset="utf-8"><title>' +
            name +
            '</title><h1>' +
            name +
            '</h1></html>\n',
        'public/healthz': 'ok\n',
        '.gitignore': '.env*\n.ever/\nnode_modules/\n',
        'AGENTS.md':
            '# ' +
            name +
            '\n\nRun `works apps check` and `works apps dev` from this folder. Edit public/index.html. Keep secrets outside public/ and confirm any change in access or deployment target with the owner.\n',
    };
    if (!doc.spec.runtime) {
        files['server.mjs'] = SERVER;
        files['Dockerfile'] = [
            'FROM node:26.15.0-alpine',
            'WORKDIR /app',
            'COPY public/ ./public/',
            'COPY server.mjs ./',
            'ENV HOST=0.0.0.0 PORT=3000',
            'USER node',
            'EXPOSE 3000',
            'CMD ["node", "server.mjs"]',
            '',
        ].join('\n');
        files['.dockerignore'] = '*\n!public/\n!public/**\n!server.mjs\n';
    }
    for (const [file, body] of Object.entries(files))
        await writeFile(join(root, file), body, { flag: 'wx' });
    await writeManifest(root, doc);
    return {
        data: { name, root, starter: options.starter ?? 'small' },
        message: 'Created ' + name,
        next: 'cd ' + name + ' && works apps dev',
    };
}

export async function checkApp(
    root = process.cwd(),
    options: { rights?: boolean; previousDocument?: string } = {},
): Promise<AppResult> {
    if (options.previousDocument !== undefined && !options.rights)
        usage('Use --rights with --previous-document.');
    const app = await readApp(root);
    const { name, spec } = app;
    const form = spec.runtime?.form ?? 'container';
    const data = {
        name,
        form,
        version: spec.appSpecVersion ?? 1,
        access: spec.access?.default ?? 'members',
    };
    if (options.rights) {
        const previous =
            options.previousDocument === undefined
                ? undefined
                : await readFileDocument(resolve(root, options.previousDocument));
        const review = await reviewDocuments(app, previous);
        return { data: { ...data, review }, message: describeRequest(review) };
    }
    return {
        data,
        message:
            'App document passed the shared rules (' + form + ', version ' + data.version + ').',
    };
}
