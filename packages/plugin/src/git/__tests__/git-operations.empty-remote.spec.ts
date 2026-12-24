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

/** A bare repository with no commit, served at `<base>/o/<name>.git`, whose HEAD names `initialBranch`. */
function makeEmptyRemote(name: string, initialBranch = 'main'): string {
	const bare = path.join(root, 'o', `${name}.git`);
	runGit(['init', '--quiet', '--bare', `--initial-branch=${initialBranch}`, bare]);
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

/** Write `filepath` in the checkout and commit it. */
async function commitFile(dir: string, filepath: string): Promise<string> {
	await fs.promises.mkdir(path.dirname(path.join(dir, filepath)), { recursive: true });
	await fs.promises.writeFile(path.join(dir, filepath), `${filepath}\n`);
	await git.add({ fs, dir, filepath });
	return git.commit({ fs, dir, message: `add ${filepath}`, author: AUTHOR });
}

/** Write `.works/works.yml` in the checkout and commit it, as the works.yml sync does. */
function commitWorksConfig(dir: string): Promise<string> {
	return commitFile(dir, '.works/works.yml');
}

/** Delete the repository and make it again, empty, under the same name. */
function remakeEmptyRemote(name: string): void {
	fs.rmSync(path.join(root, 'o', `${name}.git`), { recursive: true, force: true });
	makeEmptyRemote(name);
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

	it('drops the checkout of a repository that was deleted and made again empty', async () => {
		const bare = makeEmptyRemote('remade');
		const seed = makeOps('remade-seed');
		const seedDir = await seed.cloneOrPull({ owner: 'o', repo: 'remade', token: 't' });
		await commitFile(seedDir, 'data/old/old.yml');
		await seed.push({ dir: seedDir, token: 't' });
		// Like a hosted repository, HEAD names the branch the first push created.
		runGit(['symbolic-ref', 'HEAD', `refs/heads/${await seed.getCurrentBranch(seedDir)}`], bare);
		const ops = makeOps('remade');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'remade', token: 't' });
		expect(fs.existsSync(path.join(dir, 'data', 'old', 'old.yml'))).toBe(true);

		remakeEmptyRemote('remade');

		await expect(ops.pull(dir, 't', AUTHOR)).rejects.toThrow();
		expect(await ops.cloneOrPull({ owner: 'o', repo: 'remade', token: 't' })).toBe(dir);
		expect(fs.existsSync(path.join(dir, 'data', 'old', 'old.yml'))).toBe(false);
	});

	it('drops the checkout that pushed the first commit of a repository deleted and made again since', async () => {
		makeEmptyRemote('remade-own');
		const ops = makeOps('remade-own');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'remade-own', token: 't' });
		await commitFile(dir, 'data/old/old.yml');
		await ops.push({ dir, token: 't' });

		remakeEmptyRemote('remade-own');

		await expect(ops.pull(dir, 't', AUTHOR)).rejects.toThrow();
		expect(await ops.cloneOrPull({ owner: 'o', repo: 'remade-own', token: 't' })).toBe(dir);
		expect(fs.existsSync(path.join(dir, 'data', 'old', 'old.yml'))).toBe(false);
	});

	it('clones it on main, so the first push creates main', async () => {
		const bare = makeEmptyRemote('first-push');
		const ops = makeOps('first-push');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'first-push', token: 't' });
		expect(await ops.getCurrentBranch(dir)).toBe('main');

		const commit = await commitWorksConfig(dir);
		await ops.push({ dir, token: 't' });
		expect(runGit(['for-each-ref', '--format=%(refname) %(objectname)'], bare)).toBe(`refs/heads/main ${commit}`);
	});

	it('clones it on the branch the caller asks for', async () => {
		makeEmptyRemote('asked-branch');
		const dir = await makeOps('asked-branch').cloneOrPull({
			owner: 'o',
			repo: 'asked-branch',
			token: 't',
			branch: 'develop'
		});

		expect(await git.currentBranch({ fs, dir })).toBe('develop');
	});

	describe('whose default branch is not main', () => {
		// An empty repository does not name its default branch to isomorphic-git: its ref advertisement carries
		// no `symref=HEAD:` capability until a branch exists. The checkout takes the caller's branch, else main.

		it('pushes its first commit to the default branch the caller passes', async () => {
			const bare = makeEmptyRemote('trunk-asked', 'trunk');
			const ops = makeOps('trunk-asked');
			const dir = await ops.cloneOrPull({ owner: 'o', repo: 'trunk-asked', token: 't', branch: 'trunk' });

			const commit = await commitWorksConfig(dir);
			await ops.push({ dir, token: 't' });

			expect(runGit(['for-each-ref', '--format=%(refname) %(objectname)'], bare)).toBe(
				`refs/heads/trunk ${commit}`
			);
			const reader = path.join(root, 'trunk-asked-reader');
			runGit(['clone', '--quiet', bare, reader]);
			expect(fs.existsSync(path.join(reader, '.works', 'works.yml'))).toBe(true);
		});

		it('pushes its first commit to main when the caller passes no branch', async () => {
			const bare = makeEmptyRemote('trunk-unasked', 'trunk');
			const ops = makeOps('trunk-unasked');
			const dir = await ops.cloneOrPull({ owner: 'o', repo: 'trunk-unasked', token: 't' });

			const commit = await commitWorksConfig(dir);
			await ops.push({ dir, token: 't' });

			expect(runGit(['for-each-ref', '--format=%(refname) %(objectname)'], bare)).toBe(
				`refs/heads/main ${commit}`
			);
			expect(runGit(['symbolic-ref', 'HEAD'], bare)).toBe('refs/heads/trunk');
		});
	});

	it('moves a checkout made on master before, still without a commit, to main', async () => {
		makeEmptyRemote('older-checkout');
		const ops = makeOps('older-checkout');
		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'older-checkout', token: 't' });
		await git.writeRef({ fs, dir, ref: 'HEAD', value: 'refs/heads/master', symbolic: true, force: true });

		expect(await ops.cloneOrPull({ owner: 'o', repo: 'older-checkout', token: 't' })).toBe(dir);
		expect(await git.currentBranch({ fs, dir })).toBe('main');
	});

	it('clones again the folder a read left before the repository existed, so its first commit is pushed', async () => {
		const ops = makeOps('created-later');
		await expect(ops.cloneOrPull({ owner: 'o', repo: 'created-later', token: 't' })).rejects.toThrow();
		const bare = makeEmptyRemote('created-later');

		const dir = await ops.cloneOrPull({ owner: 'o', repo: 'created-later', token: 't' });
		const commit = await commitWorksConfig(dir);
		await ops.push({ dir, token: 't' });

		const branch = await ops.getCurrentBranch(dir);
		expect(runGit(['rev-parse', `refs/heads/${branch}`], bare)).toBe(commit);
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
