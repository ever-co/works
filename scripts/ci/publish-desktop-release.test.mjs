import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	HttpError,
	findOrCreateRelease,
	isRetryable,
	parseArgs,
	releaseBody,
	selectFiles
} from './publish-desktop-release.mjs';

test('selectFiles keeps installers, blockmaps and update manifests only', () => {
	const names = [
		'ever-works-desktop-x64-0.449.24.exe',
		'ever-works-desktop-x64-0.449.24.exe.blockmap',
		'ever-works-desktop-x86_64-0.449.24.AppImage',
		'ever-works-desktop-amd64-0.449.24.deb',
		'ever-works-desktop-arm64-0.449.24.dmg',
		'ever-works-desktop-arm64-0.449.24.zip',
		'latest.yml',
		'latest-linux.yml',
		'latest-mac.yml',
		'builder-debug.yml',
		'builder-effective-config.yaml',
		'linux-unpacked',
		'win-unpacked'
	];
	assert.deepEqual(selectFiles(names), [
		'ever-works-desktop-amd64-0.449.24.deb',
		'ever-works-desktop-arm64-0.449.24.dmg',
		'ever-works-desktop-arm64-0.449.24.zip',
		'ever-works-desktop-x64-0.449.24.exe',
		'ever-works-desktop-x64-0.449.24.exe.blockmap',
		'ever-works-desktop-x86_64-0.449.24.AppImage',
		'latest-linux.yml',
		'latest-mac.yml',
		'latest.yml'
	]);
});

test('parseArgs reads the release coordinates', () => {
	const args = parseArgs([
		'--repo',
		'ever-co/works-desktop',
		'--tag',
		'v0.449.24',
		'--prerelease',
		'--source-repo',
		'ever-co/works',
		'--source-sha',
		'abc123',
		'--dir',
		'apps/desktop/release'
	]);
	assert.deepEqual(args, {
		prerelease: true,
		repo: 'ever-co/works-desktop',
		tag: 'v0.449.24',
		source_repo: 'ever-co/works',
		source_sha: 'abc123',
		dir: 'apps/desktop/release'
	});
});

test('parseArgs rejects a missing or malformed tag and repo', () => {
	assert.throws(() => parseArgs(['--repo', 'ever-co/works-desktop', '--dir', 'x']), /missing --tag/);
	assert.throws(() => parseArgs(['--repo', 'ever-co/works-desktop', '--tag', 'latest', '--dir', 'x']), /--tag must/);
	assert.throws(() => parseArgs(['--repo', 'works-desktop', '--tag', 'v1.2.3', '--dir', 'x']), /--repo must/);
	assert.throws(() => parseArgs(['--token', 'x']), /unknown or incomplete/);
});

test('releaseBody links the platform release, the commit and the downloads page', () => {
	const body = releaseBody({ tag: 'v0.449.24', sourceRepo: 'ever-co/works', sourceSha: 'abc123' });
	assert.match(body, /releases\/tag\/v0\.449\.24/);
	assert.match(body, /commit\/abc123/);
	assert.match(body, /ever\.works\/downloads/);
});

test('isRetryable retries network errors, 5xx and 429 only', () => {
	assert.equal(isRetryable(new TypeError('fetch failed')), true);
	assert.equal(isRetryable(new HttpError('x', 502)), true);
	assert.equal(isRetryable(new HttpError('x', 429)), true);
	assert.equal(isRetryable(new HttpError('x', 404)), false);
	assert.equal(isRetryable(new HttpError('x', 422)), false);
});

function fakeFetch(answers) {
	const calls = [];
	const fetchStub = async (url, init) => {
		calls.push(`${init.method} ${url.replace('https://api.github.com', '')}`);
		const [status, body] = answers.shift();
		return { status, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
	};
	return { calls, fetchStub };
}

async function withFetch(answers, run) {
	const { calls, fetchStub } = fakeFetch(answers);
	const original = globalThis.fetch;
	globalThis.fetch = fetchStub;
	try {
		return { result: await run(), calls };
	} finally {
		globalThis.fetch = original;
	}
}

const ARGS = { repo: 'ever-co/works-desktop', tag: 'v0.449.24', prerelease: true };

test('findOrCreateRelease returns the release that already exists', async () => {
	const { result, calls } = await withFetch([[200, { id: 7 }]], () => findOrCreateRelease(ARGS, 't'));
	assert.equal(result.id, 7);
	assert.deepEqual(calls, ['GET /repos/ever-co/works-desktop/releases/tags/v0.449.24']);
});

test('findOrCreateRelease creates a prerelease that is not marked latest', async () => {
	let sent;
	const { result } = await withFetch(
		[
			[404, {}],
			[201, { id: 8 }]
		],
		async () => {
			const original = globalThis.fetch;
			globalThis.fetch = async (url, init) => {
				if (init.method === 'POST') sent = JSON.parse(init.body);
				return original(url, init);
			};
			return findOrCreateRelease(ARGS, 't');
		}
	);
	assert.equal(result.id, 8);
	assert.equal(sent.prerelease, true);
	assert.equal(sent.make_latest, 'false');
});

test('findOrCreateRelease treats 422 as a parallel cell having created it', async () => {
	const { result, calls } = await withFetch(
		[
			[404, {}],
			[422, {}],
			[200, { id: 9 }]
		],
		() => findOrCreateRelease(ARGS, 't')
	);
	assert.equal(result.id, 9);
	assert.deepEqual(calls, [
		'GET /repos/ever-co/works-desktop/releases/tags/v0.449.24',
		'POST /repos/ever-co/works-desktop/releases',
		'GET /repos/ever-co/works-desktop/releases/tags/v0.449.24'
	]);
});

test('findOrCreateRelease stops at once on 403 (token cannot write the repo)', async () => {
	await assert.rejects(
		withFetch(
			[
				[404, {}],
				[403, { message: 'Resource not accessible' }]
			],
			() => findOrCreateRelease(ARGS, 't')
		),
		(error) => error instanceof HttpError && error.status === 403
	);
});
