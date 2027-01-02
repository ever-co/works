/**
 * The docs build reads every page's front matter first and stops at the first one that is not
 * valid YAML, so a single unquoted `key: value: more` keeps the whole site (and its image) from
 * building. These checks parse every page with the same parser the build uses, and prove that
 * parser refuses the broken shape that slipped in once.
 *
 * Run: `pnpm --filter ever-works-docs test` (node's built-in runner, no dependencies).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.resolve(here, '../../../docs');

/** The build's own front matter parser, reached through `@docusaurus/core`, which depends on it. */
async function loadBuildParser() {
	const fromDocsApp = createRequire(path.resolve(here, '../package.json'));
	const fromCore = createRequire(fromDocsApp.resolve('@docusaurus/core/package.json'));
	const utils = await import(pathToFileURL(fromCore.resolve('@docusaurus/utils')).href);
	return utils.DEFAULT_PARSE_FRONT_MATTER;
}

function markdownFiles(dir) {
	const files = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...markdownFiles(full));
			continue;
		}
		if (/\.mdx?$/.test(entry.name)) {
			files.push(full);
		}
	}
	return files;
}

describe('docs front matter', () => {
	it('parses on every page the site builds', async () => {
		const parse = await loadBuildParser();
		const files = markdownFiles(docsDir);
		assert.ok(files.length > 0, `no pages found under ${docsDir}`);
		const failures = [];
		for (const filePath of files) {
			const fileContent = readFileSync(filePath, 'utf8');
			try {
				await parse({ filePath, fileContent });
			} catch (error) {
				failures.push(`${path.relative(docsDir, filePath)}: ${error.message.split('\n')[0]}`);
			}
		}
		assert.deepEqual(failures, []);
	});

	it('refuses an unquoted value that contains a colon and a space', async () => {
		const parse = await loadBuildParser();
		const fileContent = [
			'---',
			'title: Commands',
			'description: Every group in the CLI: auth, work',
			'---',
			''
		].join('\n');
		await assert.rejects(parse({ filePath: 'broken.md', fileContent }));
	});
});
