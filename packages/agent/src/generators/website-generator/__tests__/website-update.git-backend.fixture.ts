import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import * as path from 'node:path';

/**
 * Bare repositories served by `git http-backend`, for the website update specs that run the real
 * `GitFacadeService` and `GitOperations`. They need the `git` binary.
 */

export type Coordinates = { owner: string; repo: string };

export const hasGit = spawnSync('git', ['--version']).status === 0;

export function runGit(args: string[], cwd: string, input?: string): string {
    const result = spawnSync('git', args, { cwd, input, encoding: 'utf8' });
    if (result.status !== 0) {
        throw new Error(`git ${args.join(' ')} exited ${result.status}: ${result.stderr}`);
    }
    return result.stdout.trim();
}

/** The repositories under `<root>/remotes/<owner>/<repo>.git`. */
export class BareRemotes {
    constructor(private readonly root: string) {}

    get gitRoot(): string {
        return path.join(this.root, 'remotes');
    }

    dir({ owner, repo }: Coordinates): string {
        return path.join(this.gitRoot, owner, `${repo}.git`);
    }

    /** An empty repository that accepts pushes. */
    async create(repository: Coordinates): Promise<void> {
        await fs.mkdir(this.dir(repository), { recursive: true });
        runGit(['init', '--quiet', '--bare', '--initial-branch=main'], this.dir(repository));
        runGit(['config', 'http.receivepack', 'true'], this.dir(repository));
    }

    async exists(repository: Coordinates): Promise<boolean> {
        return fs
            .stat(this.dir(repository))
            .then(() => true)
            .catch(() => false);
    }

    deleteBranch(repository: Coordinates, branch: string): void {
        runGit(['update-ref', '-d', `refs/heads/${branch}`], this.dir(repository));
    }

    defaultBranch(repository: Coordinates): string {
        return runGit(['symbolic-ref', '--short', 'HEAD'], this.dir(repository));
    }

    /** The branch a clone without a branch checks out, as a provider's default branch. */
    setDefaultBranch(repository: Coordinates, branch: string): void {
        runGit(['symbolic-ref', 'HEAD', `refs/heads/${branch}`], this.dir(repository));
    }

    /** One commit on `branch` whose tree is exactly `files`, on top of `from` when given. */
    commitFiles(
        repository: Coordinates,
        branch: string,
        files: Record<string, string>,
        from?: string,
    ): string {
        const message = `${branch} of ${repository.repo}\n`;
        const stream = [
            `commit refs/heads/${branch}\ncommitter Spec <spec@example.invalid> 1700000000 +0000\n`,
            `data ${Buffer.byteLength(message)}\n${message}`,
            from ? `from ${from}\n` : '',
            'deleteall\n',
            ...Object.entries(files).map(
                ([file, content]) =>
                    `M 644 inline ${file}\ndata ${Buffer.byteLength(content)}\n${content}\n`,
            ),
        ].join('');
        runGit(['fast-import', '--quiet', '--force'], this.dir(repository), stream);
        return this.tip(repository, branch);
    }

    tip(repository: Coordinates, branch: string): string {
        return runGit(['rev-parse', `refs/heads/${branch}`], this.dir(repository));
    }

    branches(repository: Coordinates): string[] {
        return runGit(
            ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
            this.dir(repository),
        ).split('\n');
    }

    tree(repository: Coordinates, branch: string): string {
        return runGit(['rev-parse', `refs/heads/${branch}^{tree}`], this.dir(repository));
    }
}

export function serveGitHttpBackend(gitRoot: string): Promise<Server> {
    const instance = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const child = spawn('git', ['http-backend'], {
            env: {
                ...process.env,
                GIT_PROJECT_ROOT: gitRoot,
                GIT_HTTP_EXPORT_ALL: '1',
                PATH_INFO: url.pathname,
                REQUEST_METHOD: req.method ?? 'GET',
                QUERY_STRING: url.search.replace(/^\?/, ''),
                CONTENT_TYPE: req.headers['content-type'] ?? '',
                CONTENT_LENGTH: req.headers['content-length'] ?? '',
                REMOTE_USER: 'spec',
                REMOTE_ADDR: '127.0.0.1',
                SERVER_PROTOCOL: 'HTTP/1.1',
                SERVER_NAME: '127.0.0.1',
            },
        });
        const chunks: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
        child.on('close', () => {
            // A CGI answer: headers, an empty line, the body. The status is a header.
            const answer = Buffer.concat(chunks);
            const end = answer.indexOf('\r\n\r\n');
            let status = 200;
            for (const line of answer.subarray(0, end).toString('utf8').split('\r\n')) {
                const [name, value] = line.split(/:\s*/, 2);
                if (name.toLowerCase() === 'status') status = Number.parseInt(value, 10);
                else res.setHeader(name, value);
            }
            // A new connection per request: Node's server announces `Keep-Alive: timeout=5`, and the
            // client then gives a request on a reused connection 4 seconds. On a busy machine git
            // takes longer, and an update that timed out falls back to the template method.
            res.setHeader('connection', 'close');
            res.writeHead(status);
            res.end(answer.subarray(end + 4));
        });
        req.pipe(child.stdin);
    });
    return new Promise((resolve) => instance.listen(0, '127.0.0.1', () => resolve(instance)));
}
