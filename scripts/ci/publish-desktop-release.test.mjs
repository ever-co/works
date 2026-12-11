import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HttpError, isRetryable, parseArgs, releaseBody, selectFiles } from './publish-desktop-release.mjs';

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
		'--repo', 'ever-co/works-desktop',
		'--tag', 'v0.449.24',
		'--prerelease',
		'--source-repo', 'ever-co/works',
		'--source-sha', 'abc123',
		'--dir', 'apps/desktop/release'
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
