import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import git from 'isomorphic-git';
import { GitOperations } from '../git-operations.js';

/**
 * `resetBranchTo` takes back a commit whose push failed. In a checkout that other callers share,
 * those callers can have files changed or staged that are not committed yet: with `paths`, only
 * the given folders go back, and their work stays.
 */

const AUTHOR = { name: 'Test', email: 'test@example.com', timestamp: 1_700_000_000, timezoneOffset: 0 };

let baseDir: string;
let repoDir: string;
let anchor: string;

function makeOps(): GitOperations {
	return new GitOperations(
		() => ({ username: 'x-access-token', password: 'token' }),
		(owner, repo) => `https://github.example/${owner}/${repo}.git`,
		{ baseDir }
	);
}

async function write(filepath: string, content: string): Promise<void> {
	const file = path.join(repoDir, filepath);
	await fs.promises.mkdir(path.dirname(file), { recursive: true });
	await fs.promises.writeFile(file, content);
}

function read(filepath: string): Promise<string> {
	return fs.promises.readFile(path.join(repoDir, filepath), 'utf-8');
}

function exists(filepath: string): boolean {
	return fs.existsSync(path.join(repoDir, filepath));
}

/** The HEAD, working tree and index status of `filepath`, as `git.statusMatrix` gives it. */
async function statusOf(filepath: string): Promise<[number, number, number]> {
	const [[, head, workdir, stage]] = await git.statusMatrix({ fs, dir: repoDir, filepaths: [filepath] });
	return [head, workdir, stage];
}

beforeEach(async () => {
	baseDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-reset-branch-'));
	repoDir = path.join(baseDir, 'work');
	await fs.promises.mkdir(repoDir, { recursive: true });
	await git.init({ fs, dir: repoDir, defaultBranch: 'main' });
	await write('categories.yml', '- id: notes\n');
	await write('data/globe/globe.yml', 'name: Globe\n');
	await git.add({ fs, dir: repoDir, filepath: '.' });
	anchor = await git.commit({ fs, dir: repoDir, message: 'first', author: AUTHOR });

	// The commit whose push failed: a new item, Atlas, and an edit of Globe.
	await write('data/atlas/atlas.yml', 'name: Atlas\n');
	await write('data/globe/globe.yml', 'name: Globe, edited\n');
	await git.add({ fs, dir: repoDir, filepath: ['data/atlas', 'data/globe'] });
	await git.commit({ fs, dir: repoDir, message: 'Add Atlas', author: AUTHOR });

	// Another caller of the checkout, not done yet: a changed file and a staged new one.
	await write('categories.yml', '- id: notes\n- id: maps\n');
	await write('data/dune/dune.yml', 'name: Dune\n');
	await git.add({ fs, dir: repoDir, filepath: 'data/dune' });
});

afterEach(async () => {
	await fs.promises.rm(baseDir, { recursive: true, force: true });
});

describe('GitOperations.resetBranchTo', () => {
	it('puts only the given folders back, and leaves what another caller changed or staged', async () => {
		await makeOps().resetBranchTo(repoDir, 'main', anchor, ['data/atlas', 'data/globe']);

		await expect(git.resolveRef({ fs, dir: repoDir, ref: 'main' })).resolves.toBe(anchor);
		expect(exists('data/atlas/atlas.yml')).toBe(false);
		await expect(git.statusMatrix({ fs, dir: repoDir, filepaths: ['data/atlas'] })).resolves.toEqual([]);
		await expect(read('data/globe/globe.yml')).resolves.toBe('name: Globe\n');
		await expect(statusOf('data/globe/globe.yml')).resolves.toEqual([1, 1, 1]);
		await expect(read('categories.yml')).resolves.toBe('- id: notes\n- id: maps\n');
		await expect(read('data/dune/dune.yml')).resolves.toBe('name: Dune\n');
		await expect(statusOf('data/dune/dune.yml')).resolves.toEqual([0, 2, 2]);
	});

	it('keeps what another caller staged under a folder that the commit it goes back to lacks', async () => {
		repoDir = path.join(baseDir, 'without-items');
		await fs.promises.mkdir(repoDir, { recursive: true });
		await git.init({ fs, dir: repoDir, defaultBranch: 'main' });
		await write('categories.yml', '- id: notes\n');
		await git.add({ fs, dir: repoDir, filepath: '.' });
		const first = await git.commit({ fs, dir: repoDir, message: 'first', author: AUTHOR });
		await write('data/atlas/atlas.yml', 'name: Atlas\n');
		await git.add({ fs, dir: repoDir, filepath: 'data/atlas' });
		await git.commit({ fs, dir: repoDir, message: 'Add Atlas', author: AUTHOR });
		await write('data/dune/dune.yml', 'name: Dune\n');
		await git.add({ fs, dir: repoDir, filepath: 'data/dune' });
		await write('data/dune/dune.yml', 'name: Dune, later\n');

		await makeOps().resetBranchTo(repoDir, 'main', first, ['data/atlas']);

		expect(exists('data/atlas/atlas.yml')).toBe(false);
		await expect(read('data/dune/dune.yml')).resolves.toBe('name: Dune, later\n');
		await expect(statusOf('data/dune/dune.yml')).resolves.toEqual([0, 2, 3]);
	});

	it('puts the whole checkout back without paths, as before', async () => {
		await makeOps().resetBranchTo(repoDir, 'main', anchor);

		await expect(git.resolveRef({ fs, dir: repoDir, ref: 'main' })).resolves.toBe(anchor);
		expect(exists('data/atlas/atlas.yml')).toBe(false);
		await expect(read('data/globe/globe.yml')).resolves.toBe('name: Globe\n');
		await expect(read('categories.yml')).resolves.toBe('- id: notes\n');
	});
});
