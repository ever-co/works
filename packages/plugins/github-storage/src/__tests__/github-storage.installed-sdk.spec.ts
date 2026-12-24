/**
 * The plugin through the installed `octokit`, against a local HTTP server that answers like the
 * GitHub contents API. `github-storage.plugin.spec.ts` replaces Octokit with a double, so only this
 * suite sees an Octokit update that changes a request, an answer or the error class the plugin
 * tells a missing file by (`RequestError` with status 404).
 */
import { createHash } from 'node:crypto';
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubStoragePlugin } from '../github-storage.plugin.js';

const PHOTO = Buffer.from('a photo of twenty seed trays');
const PHOTO_HASH = createHash('sha256').update(PHOTO).digest('hex');
const PHOTO_KEY = `uploads/user-1/${PHOTO_HASH}.png`;
const CONTENTS = '/repos/garden/uploads-store/contents/';

/** GitHub wraps the base64 content of a file every 60 characters. */
function wrappedBase64(bytes: Buffer): string {
	const text = bytes.toString('base64');
	const lines = text.match(/.{1,60}/g) ?? [];
	return `${lines.join('\n')}\n`;
}

function contentsPath(request: LocalApiRequest): string {
	return decodeURIComponent(request.path).slice(CONTENTS.length);
}

describe('GitHubStoragePlugin through the installed Octokit', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		vi.unstubAllEnvs();
		restoreFetch();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		vi.stubEnv('GITHUB_STORAGE_MODE', 'separate-repo');
		vi.stubEnv('GITHUB_STORAGE_TOKEN', 'test-token');
		vi.stubEnv('GITHUB_STORAGE_OWNER', 'garden');
		vi.stubEnv('GITHUB_STORAGE_REPO', 'uploads-store');
		vi.stubEnv('GITHUB_STORAGE_LFS_ENABLED', 'false');
		vi.stubEnv('GITHUB_STORAGE_TRANSPORT', 'contents-api');
		api = await startLocalApi(answer);
		restoreFetch = refuseOutsideHosts({ redirect: { 'api.github.com': api.url } }).restore;
	}

	it('commits an upload through the contents API and reads it back', async () => {
		let stored: string | undefined;
		await serve((request) => {
			if (request.method === 'PUT') {
				stored = (request.json as { content: string }).content;
				return { status: 201, body: { content: { path: contentsPath(request), sha: 'blob-1' } } };
			}
			if (stored === undefined) {
				return { status: 404, body: { message: 'Not Found' } };
			}
			const file = { type: 'file', encoding: 'base64', path: contentsPath(request), sha: 'blob-1' };
			return { body: { ...file, content: wrappedBase64(Buffer.from(stored, 'base64')) } };
		});
		const plugin = new GitHubStoragePlugin();

		const put = await plugin.putObject({
			buffer: PHOTO,
			filename: 'trays.png',
			mimeType: 'image/png',
			size: PHOTO.length,
			ownerId: 'user-1'
		});
		const read = await plugin.getObject(put.key);

		expect(put.key).toBe(PHOTO_KEY);
		expect(read.buffer.equals(PHOTO)).toBe(true);
		expect(read.mimeType).toBe('image/png');
		const [lookup, write] = api.requests;
		expect(lookup.method).toBe('GET');
		expect(contentsPath(lookup)).toBe(PHOTO_KEY);
		expect(lookup.query.get('ref')).toBe('main');
		expect(lookup.headers.authorization).toBe('token test-token');
		expect(write.method).toBe('PUT');
		expect(write.json).toEqual({
			message: `upload(user-1): ${PHOTO_HASH}.png`,
			content: PHOTO.toString('base64'),
			branch: 'main'
		});
	});

	it('treats a file GitHub does not have as already deleted', async () => {
		await serve(() => ({ status: 404, body: { message: 'Not Found' } }));

		await expect(new GitHubStoragePlugin().deleteObject(PHOTO_KEY)).resolves.toBeUndefined();
		expect(api.requests.map((request) => request.method)).toEqual(['GET']);
	});

	it('still fails a read when GitHub refuses the token', async () => {
		await serve(() => ({ status: 401, body: { message: 'Bad credentials' } }));

		await expect(new GitHubStoragePlugin().getObject(PHOTO_KEY)).rejects.toMatchObject({ status: 401 });
	});
});
