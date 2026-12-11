#!/usr/bin/env node
// Attach the Ever Works Desktop installers of one build cell to a GitHub release.
//
// Used by .github/workflows/desktop-build.yml after packaging. Each OS cell (linux, windows, macos) runs as its own job, in
// parallel, so this script must be safe to run several times for one tag: it finds the release or creates it, treats
// "already exists" from a parallel cell as found, and replaces an asset of the same name instead of failing on it.
//
//   node scripts/ci/publish-desktop-release.mjs --repo ever-co/works-desktop --tag v0.449.24 [--prerelease] \
//     --source-repo ever-co/works --source-sha <sha> --dir apps/desktop/release
//
// The token comes from GH_TOKEN (never an argument: arguments show in process listings). It needs contents: write on --repo.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://api.github.com';
const UPLOADS = 'https://uploads.github.com';

/** Files a cell publishes: installers, their blockmaps and electron-builder's update manifests (latest*.yml). */
export const PUBLISHED_FILE = /(\.(exe|dmg|zip|AppImage|deb|rpm|blockmap)|^latest(-[a-z0-9]+)?\.yml)$/;

export function selectFiles(names) {
	return names.filter((name) => PUBLISHED_FILE.test(name)).sort();
}

export function parseArgs(argv) {
	const args = { prerelease: false };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === '--prerelease') {
			args.prerelease = true;
			continue;
		}
		const match = /^--(repo|tag|dir|source-repo|source-sha)$/.exec(arg);
		if (!match || i + 1 >= argv.length) {
			throw new Error(`unknown or incomplete argument: ${arg}`);
		}
		args[match[1].replace('-', '_')] = argv[i + 1];
		i += 1;
	}
	for (const required of ['repo', 'tag', 'dir']) {
		if (!args[required]) throw new Error(`missing --${required.replace('_', '-')}`);
	}
	if (!/^[\w.-]+\/[\w.-]+$/.test(args.repo)) throw new Error(`--repo must be owner/name, got ${args.repo}`);
	if (!/^v\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(args.tag)) throw new Error(`--tag must look like v1.2.3, got ${args.tag}`);
	return args;
}

export function releaseBody({ tag, sourceRepo, sourceSha }) {
	const lines = [`Ever Works Desktop ${tag}.`, ''];
	if (sourceRepo) {
		lines.push(`Platform release notes: https://github.com/${sourceRepo}/releases/tag/${tag}`);
		if (sourceSha) lines.push(`Built from https://github.com/${sourceRepo}/commit/${sourceSha}`);
		lines.push('');
	}
	lines.push('Downloads: https://ever.works/downloads');
	return lines.join('\n');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(method, url, token, { body, headers = {}, accept = [200] } = {}) {
	let lastError;
	for (let attempt = 1; attempt <= 4; attempt += 1) {
		try {
			const res = await fetch(url, {
				method,
				body,
				headers: {
					Accept: 'application/vnd.github+json',
					Authorization: `Bearer ${token}`,
					'X-GitHub-Api-Version': '2022-11-28',
					'User-Agent': 'ever-works-desktop-publisher',
					...headers
				}
			});
			if (accept.includes(res.status)) {
				const text = await res.text();
				return { status: res.status, json: text ? JSON.parse(text) : null };
			}
			const detail = (await res.text()).slice(0, 300);
			lastError = new Error(`${method} ${url} -> ${res.status}: ${detail}`);
			if (res.status < 500 && res.status !== 429) throw lastError;
		} catch (error) {
			lastError = error;
			if (error.message.includes(' -> 4') && !error.message.includes(' -> 429')) throw error;
		}
		await sleep(2000 * attempt);
	}
	throw lastError;
}

async function findOrCreateRelease(args, token) {
	const byTag = `${API}/repos/${args.repo}/releases/tags/${encodeURIComponent(args.tag)}`;
	const found = await request('GET', byTag, token, { accept: [200, 404] });
	if (found.status === 200) return found.json;

	const created = await request('POST', `${API}/repos/${args.repo}/releases`, token, {
		accept: [201, 422],
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			tag_name: args.tag,
			name: args.tag,
			body: releaseBody({ tag: args.tag, sourceRepo: args.source_repo, sourceSha: args.source_sha }),
			prerelease: args.prerelease,
			make_latest: args.prerelease ? 'false' : 'true'
		})
	});
	if (created.status === 201) return created.json;
	// 422: a parallel cell created it a moment ago.
	for (let attempt = 1; attempt <= 5; attempt += 1) {
		const again = await request('GET', byTag, token, { accept: [200, 404] });
		if (again.status === 200) return again.json;
		await sleep(2000 * attempt);
	}
	throw new Error(`release ${args.tag} could not be created or found on ${args.repo}`);
}

async function uploadAsset(args, release, file, token) {
	const name = path.basename(file);
	const existing = (release.assets || []).find((asset) => asset.name === name);
	if (existing) {
		await request('DELETE', `${API}/repos/${args.repo}/releases/assets/${existing.id}`, token, { accept: [204, 404] });
	}
	const data = readFileSync(file);
	const url = `${UPLOADS}/repos/${args.repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`;
	await request('POST', url, token, {
		accept: [201],
		body: data,
		headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length) }
	});
	console.log(`[publish-desktop-release] uploaded ${name} (${(data.length / 1048576).toFixed(1)} MiB)`);
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const token = process.env.GH_TOKEN || '';
	if (!token) throw new Error('GH_TOKEN is not set');

	const files = selectFiles(readdirSync(args.dir))
		.map((name) => path.join(args.dir, name))
		.filter((file) => statSync(file).isFile());
	if (files.length === 0) throw new Error(`no installer files in ${args.dir}`);

	const release = await findOrCreateRelease(args, token);
	console.log(`[publish-desktop-release] ${args.repo} ${args.tag}: ${release.html_url}`);
	for (const file of files) {
		await uploadAsset(args, release, file, token);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(`::error title=Desktop release::${error.message}`);
		process.exit(1);
	});
}
