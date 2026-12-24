import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import git from 'isomorphic-git';
import { GitOperations } from '../git-operations.js';
import { serveGitHttpBackend } from './fixtures/git-http-backend.js';

/**
 * A repository that exists and has no commit yet, as a data repository is between its creation and the first
 * push of a generation. These specs run the real protocol against `git http-backend` and are skipped without
 * the `git` binary.
 */

const hasGit = spawnSync('git', ['--version']).status === 0;
const AUTHOR = { name: 'Spec', email: 'spec@example.invalid' };

let root: string;
let server: Server;
let baseUrl: string;

function runGit(args: string[], cwd?: string): string {
	const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
	if (result.status !== 0) {
		throw new Error(`git ${args.join(' ')} exited ${result.status}: ${result.stderr}`);
	}
	return result.stdout.trim();
}

/** A bare repository with no commit, served at `<base>/o/<name>.git`. */
function makeEmptyRemote(name: string): string {
	const bare = path.join(root, 'o', `${name}.git`);
	runGit(['init', '--quiet', '--bare', '--initial-branch=main', bare]);
	return bare;
}

/** A `GitOperations` whose checkouts live under `<root>/<name>`. */
function makeOps(name: string): GitOperations {
	return new GitOperations(
		() => ({ username: 'x-access-token', password: 'token' }),
		(owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
		{ baseDir: path.join(root, name) }
	);
}

/** Write `.works/works.yml` in the checkout and commit it, as the works.yml sync does. */
async function commitWorksConfig(dir: string): Promise<string> {
	await fs.promises.mkdir(path.join(dir, '.works'), { recursive: true });
	await fs.promises.writeFile(path.join(dir, '.works', 'works.yml'), 'name: demo\n');
	await git.add({ fs, dir, filepath: '.works/works.yml' });
	return git.commit({ fs, dir, message: 'sync .works/works.yml', author: AUTHOR });
}

describe.skipIf(!hasGit)('GitOperations — a repository with no commit yet', () => {
	beforeAll(async () => {
		root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-empty-remote-'));
		server = await serveGitHttpBackend(root);
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	}, 120_000);

	afterAll(async () => {
		await new Promise<void>((resolve) => server?.close(() => resolve()));
		await fs.promises.rm(root, { recursive: true, force: true }).catch(() => undefined);
	});

	it('pulls nothing in and keeps the commit made in the checkout, which the push then sends', async () => {
		const bare = makeEmptyRemote('pull');
		const ops = makeOps('pull');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'pull', token: 't' });
		const commit = await commitWorksConfig(dir);

		await ops.pull(dir, 't', AUTHOR);
		expect(await git.resolveRef({ fs, dir, ref: 'HEAD' })).toBe(commit);

		await ops.push({ dir, token: 't' });
		const branch = await ops.getCurrentBranch(dir);
		expect(runGit(['rev-parse', `refs/heads/${branch}`], bare)).toBe(commit);
	});

	it('keeps the checkout, its commit included, on the next cloneOrPull', async () => {
		makeEmptyRemote('again');
		const ops = makeOps('again');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'again', token: 't' });
		const commit = await commitWorksConfig(dir);

		expect(await ops.cloneOrPull({ owner: 'o', repo: 'again', token: 't' })).toBe(dir);
		expect(await git.resolveRef({ fs, dir, ref: 'HEAD' })).toBe(commit);
	});

	it('still refuses a pull from a repository that has commits but not the branch', async () => {
		const bare = makeEmptyRemote('renamed');
		const ops = makeOps('renamed');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'renamed', token: 't' });
		await commitWorksConfig(dir);
		await ops.push({ dir, token: 't' });
		const branch = await ops.getCurrentBranch(dir);
		runGit(['branch', '-m', `${branch}`, 'renamed'], bare);
		runGit(['symbolic-ref', 'HEAD', 'refs/heads/renamed'], bare);

		await expect(ops.pull(dir, 't', AUTHOR)).rejects.toMatchObject({ code: 'NotFoundError' });
	});
});
