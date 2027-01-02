import { lstat, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { AppError } from './output';
import { readApp } from './project';

const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
};

// Deliberately limited to public/. A checkout cannot point the local server at private files.
async function asset(root: string, file: string) {
    if (!/^(\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+$/.test(file)) return;
    let current = root;
    const parts = ['public', ...file.slice(1).split('/')];
    for (const [i, part] of parts.entries()) {
        current = join(current, part);
        const info = await lstat(current).catch(() => null);
        if (!info || info.isSymbolicLink()) return;
        if (
            i < parts.length - 1
                ? !info.isDirectory()
                : !info.isFile() || info.size > 32 * 1024 * 1024
        )
            return;
    }
    return readFile(current).catch(() => undefined);
}

export async function preview(root: string, port: number) {
    const { spec } = await readApp(root);
    if (spec.runtime?.form === 'container') {
        throw new AppError(
            'unsupported_preview',
            'Use a container host for this App. Check the project README for database and gateway setup.',
        );
    }
    if (spec.runtime?.form === 'worker') {
        throw new AppError(
            'unsupported_preview',
            'Use works apps dev --via one to preview a worker with the local gateway.',
        );
    }
    if (
        (spec.runtime &&
            (spec.runtime.form !== 'static' || spec.runtime.static?.dir !== 'public')) ||
        !(await asset(root, '/index.html'))
    ) {
        throw new AppError(
            'unsupported_preview',
            'Preview serves public/index.html. Use your own trusted development command for other layouts.',
        );
    }
    const server = createServer(async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405).end();
            return;
        }
        const path = req.url?.split('?')[0] ?? '';
        const file = path === '/' ? '/index.html' : path;
        const body = await asset(root, file);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (!body) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {
            'Content-Type': types[extname(file)] ?? 'application/octet-stream',
        }).end(body);
    });
    await new Promise<void>((ready, fail) => {
        server.once('error', () =>
            fail(
                new AppError(
                    'preview_unavailable',
                    'Could not bind the preview. Choose another --port.',
                ),
            ),
        );
        server.listen(port, '127.0.0.1', () => ready());
    });
    return server;
}
