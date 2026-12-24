import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import git from 'isomorphic-git';
import { GitOperations } from '../git-operations.js';

/**
 * `unstage` puts files staged beside a commit that was taken back out of the index again: a pull
 * removes from the disk a staged file that the pulled commit lacks, never an untracked one.
 */

const AUTHOR = { name: 'Test', email: 'test@example.com', timestamp: 1_700_000_000, timezoneOffset: 0 };

let baseDir: string;
let repoDir: string;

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

/** The HEAD, working tree and index status of `filepath`, as `git.statusMatrix` gives it. */
async function statusOf(filepath: string): Promise<[number, number, number]> {
	const [[, head, workdir, stage]] = await git.statusMatrix({ fs, dir: repoDir, filepaths: [filepath] });
	return [head, workdir, stage];
}

beforeEach(async () => {
	baseDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-unstage-'));
	repoDir = path.join(baseDir, 'work');
	await fs.promises.mkdir(repoDir, { recursive: true });
	await git.init({ fs, dir: repoDir, defaultBranch: 'main' });
	await write('README.md', 'field notes\n');
	await write('data/globe/globe.yml', 'name: Globe\n');
	await git.add({ fs, dir: repoDir, filepath: '.' });
	await git.commit({ fs, dir: repoDir, message: 'first', author: AUTHOR });
});

afterEach(async () => {
	await fs.promises.rm(baseDir, { recursive: true, force: true });
});

describe('GitOperations.unstage', () => {
	it('puts new, changed and deleted files back out of the index and leaves them on the disk', async () => {
		await write('notes.md', 'draft\n');
		await write('README.md', 'field notes, edited\n');
		await fs.promises.rm(path.join(repoDir, 'data/globe/globe.yml'));
		await git.add({ fs, dir: repoDir, filepath: ['notes.md', 'README.md'] });
		await git.remove({ fs, dir: repoDir, filepath: 'data/globe/globe.yml' });

		await makeOps().unstage(repoDir, ['notes.md', 'README.md', 'data/globe/globe.yml']);

		await expect(read('notes.md')).resolves.toBe('draft\n');
		await expect(statusOf('notes.md')).resolves.toEqual([0, 2, 0]);
		await expect(read('README.md')).resolves.toBe('field notes, edited\n');
		await expect(statusOf('README.md')).resolves.toEqual([1, 2, 1]);
		expect(fs.existsSync(path.join(repoDir, 'data/globe/globe.yml'))).toBe(false);
		await expect(statusOf('data/globe/globe.yml')).resolves.toEqual([1, 0, 1]);
	});

	it('leaves what is staged outside the given files', async () => {
		await write('notes.md', 'draft\n');
		await write('data/dune/dune.yml', 'name: Dune\n');
		await git.add({ fs, dir: repoDir, filepath: ['notes.md', 'data/dune'] });

		await makeOps().unstage(repoDir, ['notes.md']);

		await expect(statusOf('notes.md')).resolves.toEqual([0, 2, 0]);
		await expect(statusOf('data/dune/dune.yml')).resolves.toEqual([0, 2, 2]);
	});
});
