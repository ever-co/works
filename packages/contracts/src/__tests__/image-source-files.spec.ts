import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every image is built from the repository minus what `.dockerignore` leaves out, while tests and type checks see
 * the whole repository. A source file in a folder named `build`, `dist` or `out` therefore passes every check and
 * is missing only when the image is built.
 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

interface IgnoreRule {
	line: string;
	keeps: boolean;
	pattern: RegExp;
}

interface PackageManifest {
	name: string;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
}

interface LeftOutFolder {
	folder: string;
	readBy: string;
}

/** Folders that stay out of the images on purpose, with the one file that reads them. */
const LEFT_OUT_ON_PURPOSE: LeftOutFolder[] = [
	{
		// `trigger deploy` bundles the worker from a full checkout, and no image compiles its config file.
		folder: 'packages/tasks/src/build/',
		readBy: 'packages/tasks/trigger.config.ts'
	}
];

function readRepoFile(file: string): string {
	return readFileSync(resolve(REPO_ROOT, file), 'utf8').replace(/\r\n/g, '\n');
}

function listTrackedFiles(): string[] {
	const listed = execFileSync('git', ['ls-files', '-z'], {
		cwd: REPO_ROOT,
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024
	});
	return listed.split('\0').filter((file) => file !== '');
}

/** The pattern syntax of `.dockerignore`: `**` crosses folders, and a matched folder takes its content with it. */
function toRegExp(pattern: string): RegExp {
	const source = pattern.replace(/\*\*\/?$|\*\*\/?|\*|\?|[.+^${}()|]/g, (part, offset: number) => {
		const isLast = offset + part.length === pattern.length;
		if (part.startsWith('**')) {
			return isLast ? '.*' : '(?:.*/)?';
		}
		if (part === '*') {
			return '[^/]*';
		}
		if (part === '?') {
			return '[^/]';
		}
		return `\\${part}`;
	});
	return new RegExp(`^${source}(?:/.*)?$`);
}

function parseDockerignore(content: string): IgnoreRule[] {
	const rules: IgnoreRule[] = [];
	for (const rawLine of content.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line === '' || rawLine.startsWith('#')) {
			continue;
		}
		const keeps = line.startsWith('!');
		const written = keeps ? line.slice(1).trim() : line;
		const pattern = posix.normalize(written).replace(/^\/|\/$/g, '');
		rules.push({ line, keeps, pattern: toRegExp(pattern) });
	}
	return rules;
}

/** The line that leaves the file out, or undefined when the file reaches the build. The last matching line decides. */
function findIgnoringLine(file: string, rules: IgnoreRule[]): string | undefined {
	const deciding = rules.filter((rule) => rule.pattern.test(file)).at(-1);
	if (deciding === undefined || deciding.keeps) {
		return undefined;
	}
	return deciding.line;
}

/** The paths a Dockerfile copies from the repository, written as folders. `--from` copies from another stage. */
function listCopiedFolders(dockerfile: string): string[] {
	const folders: string[] = [];
	for (const [, written] of dockerfile.matchAll(/^COPY (.+)$/gm)) {
		const words = written.trim().split(/\s+/);
		const isFromAnotherStage = words.some((word) => word.startsWith('--from='));
		if (isFromAnotherStage) {
			continue;
		}
		const sources = words.filter((word) => !word.startsWith('--')).slice(0, -1);
		folders.push(...sources.map((source) => posix.join(source, '/')));
	}
	return folders;
}

/** What the Dockerfiles take from the repository: each pruned app with its workspace packages, and copied folders. */
function listImageFolders(trackedFiles: string[]): string[] {
	const manifestsByName = new Map<string, { folder: string; manifest: PackageManifest }>();
	for (const file of trackedFiles) {
		if (/^(apps|packages)\/.*package\.json$/.test(file)) {
			const manifest = JSON.parse(readRepoFile(file)) as PackageManifest;
			manifestsByName.set(manifest.name, { folder: `${posix.dirname(file)}/`, manifest });
		}
	}

	const folders = new Set<string>();
	const addPackage = (name: string): void => {
		const found = manifestsByName.get(name);
		if (found === undefined || folders.has(found.folder)) {
			return;
		}
		folders.add(found.folder);
		const { dependencies, devDependencies, optionalDependencies } = found.manifest;
		const needed = { ...dependencies, ...devDependencies, ...optionalDependencies };
		for (const [dependency, range] of Object.entries(needed)) {
			if (range.startsWith('workspace:')) {
				addPackage(dependency);
			}
		}
	};

	for (const dockerfile of trackedFiles.filter((file) => /^\.deploy\/docker\/[^/]+\/Dockerfile$/.test(file))) {
		const content = readRepoFile(dockerfile);
		for (const [, scope] of content.matchAll(/turbo prune --scope=(\S+)/g)) {
			addPackage(scope);
		}
		for (const folder of listCopiedFolders(content)) {
			folders.add(folder);
		}
	}
	const existing = [...folders].filter((folder) => trackedFiles.some((file) => file.startsWith(folder)));
	return existing.sort();
}

function isTestFile(file: string): boolean {
	return /\.(spec|test|spec-d)\.|\/(__tests__|e2e)\//.test(file);
}

/** `.env*` files are left out so that no value of a developer machine gets into an image. */
function isEnvFile(file: string): boolean {
	return basename(file).startsWith('.env');
}

const trackedFiles = listTrackedFiles();
const imageFolders = listImageFolders(trackedFiles);
const rules = parseDockerignore(readRepoFile('.dockerignore'));
const imageSourceFiles = trackedFiles.filter((file) => {
	const isInImage = imageFolders.some((folder) => file.startsWith(folder));
	return isInImage && !isTestFile(file) && !isEnvFile(file);
});
const leftOutFiles = imageSourceFiles.filter((file) => findIgnoringLine(file, rules) !== undefined);

/** The repository paths a source file names: relative ones, and those of the `@src/` alias of its package. */
function listNamedPaths(file: string, content: string, packageFolder: string): string[] {
	const quoted = content.matchAll(/['"]((?:\.{1,2}|@src)\/[^'"]+)['"]/g);
	return [...quoted].map(([, path]) => {
		if (path.startsWith('@src/')) {
			return posix.join(packageFolder, path.slice(1));
		}
		return posix.join(posix.dirname(file), path);
	});
}

/** Whether the path is the folder itself (its index file) or something in it. */
function isInFolder(path: string, folder: string): boolean {
	return `${path}/`.startsWith(folder);
}

/** The source files of the same package, outside the folder, that name the folder or a file of it. */
function listReaders({ folder, readBy }: LeftOutFolder): string[] {
	const packageFolder = `${posix.dirname(readBy)}/`;
	const outsideFiles = imageSourceFiles.filter((file) => {
		const isOutside = file.startsWith(packageFolder) && !file.startsWith(folder);
		return isOutside && /\.[cm]?[jt]sx?$/.test(file);
	});
	return outsideFiles.filter((file) => {
		const namedPaths = listNamedPaths(file, readRepoFile(file), packageFolder);
		return namedPaths.some((path) => isInFolder(path, folder));
	});
}

const leftOutOnPurpose = LEFT_OUT_ON_PURPOSE.map((entry) => ({ ...entry, readers: listReaders(entry) }));

describe('.dockerignore and the source files of the images', () => {
	it('leaves out no source file that an image is built from', () => {
		const unexpected = leftOutFiles.filter(
			(file) => !LEFT_OUT_ON_PURPOSE.some(({ folder }) => file.startsWith(folder))
		);
		const problems = unexpected.map(
			(file) =>
				`${file} never reaches the image build, because the line "${findIgnoringLine(file, rules)}" in ` +
				'.dockerignore leaves it out. Move it to a folder with another name.'
		);

		expect(problems).toEqual([]);
	});

	it.each(leftOutOnPurpose)('$folder is still left out, and only $readBy reads it', ({ folder, readBy, readers }) => {
		expect(leftOutFiles.some((file) => file.startsWith(folder))).toBe(true);
		expect(readers).toEqual([readBy]);
	});

	it('looks at the apps of all images and at what they are built from', () => {
		expect(imageFolders).toEqual(
			expect.arrayContaining([
				'apps/api/',
				'apps/docs/',
				'apps/mcp/',
				'apps/node/',
				'apps/web/',
				'docs/',
				'packages/agent/',
				'packages/app-launcher/',
				'packages/plugins/'
			])
		);
		expect(imageFolders).not.toContain('apps/desktop/');
		expect(imageSourceFiles).toContain('apps/web/next.config.ts');
	});
});

describe('the reading of a Dockerfile', () => {
	it('finds every copied path, with and without a flag or a slash at its end', () => {
		const dockerfile = [
			'COPY docs/ ./docs/',
			'COPY packages/agent ./packages/agent',
			'COPY --link --chown=node:node apps/docs/ ./apps/docs/',
			'COPY apps/web/ packages/plugins/ ./both/'
		].join('\n');

		expect(listCopiedFolders(dockerfile)).toEqual([
			'docs/',
			'packages/agent/',
			'apps/docs/',
			'apps/web/',
			'packages/plugins/'
		]);
	});

	it('takes nothing that comes from another stage', () => {
		const dockerfile = 'COPY --from=builder /app/out/ ./\nCOPY --link --from=builder /app/dist/ ./';

		expect(listCopiedFolders(dockerfile)).toEqual([]);
	});
});

describe('the readers of a folder that is left out', () => {
	const readsBuildFolder = (path: string): boolean => {
		const named = listNamedPaths('packages/tasks/src/run.ts', `import { x } from '${path}';`, 'packages/tasks/');
		return named.some((namedPath) => isInFolder(namedPath, 'packages/tasks/src/build/'));
	};

	it('counts a file of the folder, the folder itself and the alias of the package', () => {
		expect(readsBuildFolder('./build/plan')).toBe(true);
		expect(readsBuildFolder('./build')).toBe(true);
		expect(readsBuildFolder('@src/build/plan')).toBe(true);
		expect(readsBuildFolder('@src/build')).toBe(true);
	});

	it('does not count a folder or a file whose name only starts the same', () => {
		expect(readsBuildFolder('./builds/plan')).toBe(false);
		expect(readsBuildFolder('./build-info')).toBe(false);
		expect(readsBuildFolder('../build/plan')).toBe(false);
	});
});

describe('the reading of .dockerignore', () => {
	const ignoringLine = (file: string, ...lines: string[]): string | undefined =>
		findIgnoringLine(file, parseDockerignore(lines.join('\r\n')));

	it('matches a folder at any depth with **/, with everything below it', () => {
		expect(ignoringLine('apps/web/src/lib/build/step.ts', '**/build')).toBe('**/build');
		expect(ignoringLine('build/step.ts', '**/build')).toBe('**/build');
		expect(ignoringLine('apps/web/src/lib/builds/step.ts', '**/build')).toBeUndefined();
		expect(ignoringLine('apps/web/src/lib/build-info.ts', '**/build')).toBeUndefined();
	});

	it('matches a line without **/ from the root of the repository only', () => {
		expect(ignoringLine('out/index.ts', 'out')).toBe('out');
		expect(ignoringLine('apps/web/out/index.ts', 'out')).toBeUndefined();
		expect(ignoringLine('apps/web/out/index.ts', '/apps/web/out/')).toBe('/apps/web/out/');
	});

	it('keeps * and ? inside one folder and takes a dot as a dot', () => {
		expect(ignoringLine('src/server.log', 'src/*.log')).toBe('src/*.log');
		expect(ignoringLine('src/a/server.log', 'src/*.log')).toBeUndefined();
		expect(ignoringLine('src/serverXlog', 'src/*.log')).toBeUndefined();
		expect(ignoringLine('src/v1/a.ts', 'src/v?')).toBe('src/v?');
		expect(ignoringLine('src/a/b.ts', 'src/**')).toBe('src/**');
	});

	it('lets the last matching line decide', () => {
		const file = 'packages/tasks/src/build/plan.ts';

		expect(ignoringLine(file, '**/build', '!packages/tasks/src/build')).toBeUndefined();
		expect(ignoringLine(file, '!packages/tasks/src/build', '**/build')).toBe('**/build');
	});

	it('skips comments and empty lines', () => {
		expect(ignoringLine('# build', '# build', '')).toBeUndefined();
	});
});
