import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import git from 'isomorphic-git';
import { GitOperations, http } from '../git-operations.js';

/**
 * A force push onto a remote branch that carries a commit of its own (2026-12-09 API OOM).
 *
 * isomorphic-git learns what the remote has only from its branch tips, and from the merge base with the
 * remote branch's tip when that tip is in the local object store. A website repository's `develop` had
 * one merge commit the template did not; every template sync therefore packed the template's whole
 * history, undeltified and in memory, until the kernel killed the API container.
 *
 * These specs run the real protocol against `git http-backend` over two identical bare repositories and
 * count the bytes each push sends: plain isomorphic-git against one, `GitOperations.push` against the
 * other. They need the `git` binary (as the e2e fake GitHub does) and are skipped without it.
 */

const hasGit = spawnSync('git', ['--version']).status === 0;

const COMMITS = 80;
const SHARED = 75; // the remote branch forked from the 75th commit
const FILE_BYTES = 20_000;
const ORPHAN_COMMITS = 60; // deeper than the negotiation's depth cut, so the fetch writes a shallow list

let root: string;
let checkout: string;
let server: Server;
let baseUrl: string;
const sent = { receivePack: new Map<string, number>(), receivePackCalls: new Map<string, number>() };

function runGit(args: string[], options: { cwd?: string; input?: Buffer } = {}): string {
	const result = spawnSync('git', args, {
		cwd: options.cwd,
		input: options.input,
		encoding: 'buffer',
		env: {
			...process.env,
			GIT_AUTHOR_NAME: 'Spec',
			GIT_AUTHOR_EMAIL: 'spec@example.invalid',
			GIT_COMMITTER_NAME: 'Spec',
			GIT_COMMITTER_EMAIL: 'spec@example.invalid'
		},
		maxBuffer: 64 * 1024 * 1024
	});
	if (result.status !== 0) {
		throw new Error(`git ${args.join(' ')} exited ${result.status}: ${result.stderr.toString('utf8')}`);
	}
	return result.stdout.toString('utf8').trim();
}

/** A `git fast-import` stream of `count` commits on `ref`, each rewriting one incompressible file. */
function history(ref: string, count: number, bytes: number): Buffer {
	const parts: Buffer[] = [];
	for (let i = 1; i <= count; i++) {
		const content = crypto.randomBytes(bytes);
		const message = `${ref} commit ${i}\n`;
		parts.push(
			Buffer.from(
				`commit ${ref}\nmark :${i}\ncommitter Spec <spec@example.invalid> ${1_700_000_000 + i * 60} +0000\n` +
					`data ${Buffer.byteLength(message)}\n${message}` +
					(i > 1 ? `from :${i - 1}\n` : '') +
					`M 644 inline file.bin\ndata ${content.length}\n`
			),
			content,
			Buffer.from('\n')
		);
	}
	return Buffer.concat(parts);
}

/** A bare repository served at `<base>/o/<name>.git`: `develop` = the shared commit plus one of its own. */
function makeRemote(name: string, sharedSha: string, orphan: Buffer): string {
	const bare = path.join(root, 'o', `${name}.git`);
	runGit(['init', '--bare', '--initial-branch=main', bare]);
	runGit(['config', 'http.receivepack', 'true'], { cwd: bare });
	runGit(['push', '--quiet', bare, `${sharedSha}:refs/heads/develop`], { cwd: checkout });
	const tree = runGit(['rev-parse', `${sharedSha}^{tree}`], { cwd: bare });
	const own = runGit(['commit-tree', tree, '-p', sharedSha, '-m', "the site's own merge"], { cwd: bare });
	runGit(['update-ref', 'refs/heads/develop', own], { cwd: bare });
	// Like any hosted repository, HEAD names a branch that exists (isomorphic-git's fetch needs it).
	runGit(['symbolic-ref', 'HEAD', 'refs/heads/develop'], { cwd: bare });
	runGit(['fast-import', '--quiet'], { cwd: bare, input: orphan });
	return bare;
}

function serveGitHttpBackend(gitRoot: string): Promise<Server> {
	const instance = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => {
			const body = Buffer.concat(chunks);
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
					HTTP_CONTENT_ENCODING: String(req.headers['content-encoding'] ?? ''),
					CONTENT_LENGTH: String(body.length),
					REMOTE_USER: 'spec',
					REMOTE_ADDR: '127.0.0.1',
					SERVER_PROTOCOL: 'HTTP/1.1',
					SERVER_NAME: '127.0.0.1'
				}
			});
			const out: Buffer[] = [];
			child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
			child.on('close', () => {
				const buffer = Buffer.concat(out);
				const crlf = buffer.indexOf('\r\n\r\n');
				const at = crlf !== -1 ? crlf : buffer.indexOf('\n\n');
				let status = 200;
				const headers: Record<string, string> = {};
				for (const line of buffer.subarray(0, at).toString('utf8').split(/\r?\n/)) {
					const colon = line.indexOf(':');
					if (colon === -1) continue;
					const key = line.slice(0, colon).trim().toLowerCase();
					const value = line.slice(colon + 1).trim();
					if (key === 'status') status = Number.parseInt(value, 10);
					else headers[key] = value;
				}
				res.writeHead(status, headers);
				res.end(buffer.subarray(at + (crlf !== -1 ? 4 : 2)));
			});
			child.stdin.end(body);
		});
	});
	return new Promise((resolve) => instance.listen(0, '127.0.0.1', () => resolve(instance)));
}

/** isomorphic-git types a request body as an async iterator, so a recorded body is handed back as one. */
async function* replayChunks(chunks: Uint8Array[]): AsyncIterableIterator<Uint8Array> {
	yield* chunks;
}

function makeOps(): GitOperations {
	return new GitOperations(
		() => ({ username: 'x-access-token', password: 'token' }),
		(owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
		{ baseDir: path.join(root, 'work') }
	);
}

describe.skipIf(!hasGit)('GitOperations.push — force push onto a branch with a commit of its own', () => {
	let tip: string;

	beforeAll(async () => {
		root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-force-push-'));
		checkout = path.join(root, 'checkout');
		runGit(['init', '--quiet', '--initial-branch=develop', checkout]);
		runGit(['fast-import', '--quiet'], {
			cwd: checkout,
			input: history('refs/heads/develop', COMMITS, FILE_BYTES)
		});
		tip = runGit(['rev-parse', 'develop'], { cwd: checkout });
		const shared = runGit(['rev-parse', `develop~${COMMITS - SHARED}`], { cwd: checkout });
		const orphan = history('refs/heads/orphan', ORPHAN_COMMITS, 64);
		makeRemote('baseline', shared, orphan);
		makeRemote('site', shared, orphan);

		server = await serveGitHttpBackend(root);
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

		const request = http.request;
		vi.spyOn(http, 'request').mockImplementation(async (req) => {
			if (req.method === 'POST' && String(req.url).endsWith('/git-receive-pack') && req.body) {
				const chunks: Uint8Array[] = [];
				for await (const chunk of req.body as AsyncIterable<Uint8Array>) chunks.push(chunk);
				const bytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
				sent.receivePack.set(String(req.url), (sent.receivePack.get(String(req.url)) ?? 0) + bytes);
				sent.receivePackCalls.set(String(req.url), (sent.receivePackCalls.get(String(req.url)) ?? 0) + 1);
				return request({ ...req, body: replayChunks(chunks) });
			}
			return request(req);
		});
	}, 120_000);

	afterAll(async () => {
		vi.restoreAllMocks();
		await new Promise<void>((resolve) => server?.close(() => resolve()));
		await fs.promises.rm(root, { recursive: true, force: true }).catch(() => undefined);
	});

	it('sends only the commits the remote lacks, lands the branch, and leaves no trace in the checkout', async () => {
		// Plain isomorphic-git first, while the checkout still lacks the remote's own commit.
		await git.push({
			fs,
			http,
			dir: checkout,
			ref: 'develop',
			remoteRef: 'develop',
			force: true,
			url: `${baseUrl}/o/baseline.git`,
			onAuth: () => ({ username: 'x', password: 'y' }),
			corsProxy: ''
		});

		await makeOps().push({
			dir: checkout,
			token: 'token',
			force: true,
			ref: 'develop',
			remoteRef: 'develop',
			owner: 'o',
			repo: 'site'
		});

		const baseline = sent.receivePack.get(`${baseUrl}/o/baseline.git/git-receive-pack`) ?? 0;
		const negotiated = sent.receivePack.get(`${baseUrl}/o/site.git/git-receive-pack`) ?? 0;
		// One pack per remote: a retried push would add a second one and blur the byte counts.
		expect(sent.receivePackCalls.get(`${baseUrl}/o/baseline.git/git-receive-pack`)).toBe(1);
		expect(sent.receivePackCalls.get(`${baseUrl}/o/site.git/git-receive-pack`)).toBe(1);
		// The whole history is ~80 x 20 kB; what the remote lacks is the last 5 commits.
		expect(baseline).toBeGreaterThan(COMMITS * FILE_BYTES * 0.9);
		expect(negotiated).toBeGreaterThan(0);
		expect(negotiated).toBeLessThan((COMMITS - SHARED + 2) * FILE_BYTES * 1.2);

		for (const name of ['baseline', 'site']) {
			expect(runGit(['rev-parse', 'refs/heads/develop'], { cwd: path.join(root, 'o', `${name}.git`) })).toBe(tip);
			expect(
				runGit(['fsck', '--connectivity-only', '--no-dangling', '--no-progress'], {
					cwd: path.join(root, 'o', `${name}.git`)
				})
			).toBe('');
		}

		const refs = await git.listRefs({ fs, dir: checkout, filepath: 'refs' });
		expect(refs.filter((ref) => ref.includes('ew-push'))).toEqual([]);
		expect(fs.existsSync(path.join(checkout, '.git', 'shallow'))).toBe(false);
		expect(fs.readFileSync(path.join(checkout, '.git', 'config'), 'utf8')).not.toContain('ew-push');
	}, 120_000);
});

describe('GitOperations.push — when the force-push negotiation does not run or fails', () => {
	let dir: string;

	afterEach(async () => {
		vi.restoreAllMocks();
		if (dir) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
	});

	async function repo(): Promise<string> {
		dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-force-push-unit-'));
		await git.init({ fs, dir, defaultBranch: 'develop' });
		await fs.promises.writeFile(path.join(dir, 'a.txt'), 'a\n');
		await git.add({ fs, dir, filepath: 'a.txt' });
		await git.commit({ fs, dir, message: 'a', author: { name: 'Spec', email: 'spec@example.invalid' } });
		return dir;
	}

	const ops = () =>
		new GitOperations(
			() => ({ username: 'x-access-token', password: 'token' }),
			(owner, repoName) => `https://git.example/${owner}/${repoName}.git`,
			{ baseDir: os.tmpdir() }
		);

	it('does not look at the remote before a push that is not forced', async () => {
		const checkoutDir = await repo();
		const listServerRefs = vi.spyOn(git, 'listServerRefs');
		const push = vi.spyOn(git, 'push').mockResolvedValue({ ok: true, error: null, refs: {} });

		await ops().push({ dir: checkoutDir, token: 't', ref: 'develop', remoteRef: 'develop', owner: 'o', repo: 'r' });

		expect(listServerRefs).not.toHaveBeenCalled();
		expect(push).toHaveBeenCalledTimes(1);
	});

	it('still pushes when the negotiation cannot reach the remote', async () => {
		const checkoutDir = await repo();
		vi.spyOn(git, 'listServerRefs').mockRejectedValue(new Error('HTTP Error: 502'));
		const fetch = vi.spyOn(git, 'fetch');
		const push = vi.spyOn(git, 'push').mockResolvedValue({ ok: true, error: null, refs: {} });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		await ops().push({
			dir: checkoutDir,
			token: 't',
			force: true,
			ref: 'develop',
			remoteRef: 'develop',
			owner: 'o',
			repo: 'r'
		});

		expect(fetch).not.toHaveBeenCalled();
		expect(push).toHaveBeenCalledTimes(1);
		expect(push.mock.calls[0][0]).toMatchObject({ force: true, ref: 'develop', remoteRef: 'develop' });
		// A skipped negotiation is visible in the logs, never silent.
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('HTTP Error: 502'));
	});

	it('fetches nothing when the remote tip is already in the checkout', async () => {
		const checkoutDir = await repo();
		const head = await git.resolveRef({ fs, dir: checkoutDir, ref: 'develop' });
		vi.spyOn(git, 'listServerRefs').mockResolvedValue([{ ref: 'refs/heads/develop', oid: head }]);
		const fetch = vi.spyOn(git, 'fetch');
		vi.spyOn(git, 'push').mockResolvedValue({ ok: true, error: null, refs: {} });

		await ops().push({
			dir: checkoutDir,
			token: 't',
			force: true,
			ref: 'develop',
			remoteRef: 'develop',
			owner: 'o',
			repo: 'r'
		});

		expect(fetch).not.toHaveBeenCalled();
	});

	it('removes its temporary refs and puts the shallow list back when the fetch fails', async () => {
		const checkoutDir = await repo();
		await fs.promises.writeFile(path.join(checkoutDir, '.git', 'shallow'), `${'c'.repeat(40)}\n`);
		vi.spyOn(git, 'listServerRefs').mockResolvedValue([{ ref: 'refs/heads/develop', oid: 'f'.repeat(40) }]);
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const fetch = vi.spyOn(git, 'fetch').mockImplementation(async () => {
			await fs.promises.writeFile(path.join(checkoutDir, '.git', 'shallow'), `${'d'.repeat(40)}\n`);
			throw new Error('HTTP Error: 500');
		});
		const push = vi.spyOn(git, 'push').mockResolvedValue({ ok: true, error: null, refs: {} });

		await ops().push({
			dir: checkoutDir,
			token: 't',
			force: true,
			ref: 'develop',
			remoteRef: 'develop',
			owner: 'o',
			repo: 'r'
		});

		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch.mock.calls[0][0]).toMatchObject({
			url: 'https://git.example/o/r.git',
			corsProxy: '',
			singleBranch: false,
			tags: false
		});
		expect(push).toHaveBeenCalledTimes(1);
		const refs = await git.listRefs({ fs, dir: checkoutDir, filepath: 'refs' });
		expect(refs.filter((ref) => ref.includes('ew-push'))).toEqual([]);
		expect(await fs.promises.readFile(path.join(checkoutDir, '.git', 'shallow'), 'utf8')).toBe(
			`${'c'.repeat(40)}\n`
		);
	});
});
