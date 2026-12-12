import { describe, expect, it } from 'vitest';
import { localStackEnvEntries } from './local-ports';
import type { BundleManifest, LayoutIo } from './runtime-layout';
import {
	BUNDLE_DIR_NAME,
	BUNDLE_MANIFEST_NAME,
	REPO_MARKER,
	parseBundleManifest,
	resolveRuntimeLayout,
	resolveServiceLaunch,
	toLayoutSummary
} from './runtime-layout';

/** Deliberately POSIX-ish join with `..` collapsing, so tests are platform-independent. */
function join(...segments: string[]): string {
	const parts: string[] = [];
	for (const segment of segments.join('/').split('/')) {
		if (segment === '' || segment === '.') {
			continue;
		}
		if (segment === '..') {
			parts.pop();
			continue;
		}
		parts.push(segment);
	}
	return `/${parts.join('/')}`;
}

function ioWith(files: Record<string, string>): LayoutIo {
	return {
		exists: (path: string) => Object.prototype.hasOwnProperty.call(files, path),
		readFile: (path: string) => files[path],
		join
	};
}

const manifest: BundleManifest = {
	schema: 1,
	bundled: true,
	version: '0.1.0',
	generatedAt: '2026-07-26T00:00:00.000Z',
	api: { entry: 'api/dist/main.js', cwd: 'api' },
	web: { entry: 'web/apps/web/server.js', cwd: 'web/apps/web' }
};

const bundledFiles = {
	[join('/opt/app/resources', BUNDLE_DIR_NAME, BUNDLE_MANIFEST_NAME)]: JSON.stringify(manifest)
};

describe('parseBundleManifest', () => {
	it('parses a well-formed manifest', () => {
		expect(parseBundleManifest(JSON.stringify(manifest))).toEqual(manifest);
	});

	it('rejects missing, non-JSON, non-object and future-schema payloads', () => {
		expect(parseBundleManifest(undefined)).toBeUndefined();
		expect(parseBundleManifest('{not json')).toBeUndefined();
		expect(parseBundleManifest('"a string"')).toBeUndefined();
		expect(parseBundleManifest(JSON.stringify({ ...manifest, schema: 99 }))).toBeUndefined();
		expect(parseBundleManifest(JSON.stringify({ bundled: true }))).toBeUndefined();
	});

	it('drops malformed service entries rather than trusting them', () => {
		const parsed = parseBundleManifest(JSON.stringify({ ...manifest, api: { entry: '' }, web: 42 }));
		expect(parsed?.api).toBeUndefined();
		expect(parsed?.web).toBeUndefined();
	});
});

describe('resolveRuntimeLayout', () => {
	it('prefers the bundled runtime payload shipped inside the installer', () => {
		const layout = resolveRuntimeLayout(ioWith(bundledFiles), {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar'
		});
		expect(layout.kind).toBe('bundled');
		expect(layout.bundleRoot).toBe('/opt/app/resources/app-bundle');
		expect(layout.bundleVersion).toBe('0.1.0');
		expect(layout.requiresHostToolchain).toBe(false);
	});

	it('falls back to EVER_WORKS_REPO_ROOT when the installer has no payload', () => {
		const layout = resolveRuntimeLayout(ioWith({ [join('/checkout', REPO_MARKER)]: 'packages:' }), {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar',
			envRepoRoot: '/checkout'
		});
		expect(layout.kind).toBe('repo');
		expect(layout.repoRoot).toBe('/checkout');
		expect(layout.requiresHostToolchain).toBe(true);
	});

	it('falls back to the development checkout two levels above the app path', () => {
		const layout = resolveRuntimeLayout(ioWith({ [join('/repo', REPO_MARKER)]: 'packages:' }), {
			appPath: '/repo/apps/desktop'
		});
		expect(layout.kind).toBe('repo');
		expect(layout.repoRoot).toBe('/repo');
	});

	it('reports unavailable with an explanation when nothing is present', () => {
		const layout = resolveRuntimeLayout(ioWith({}), {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar',
			envRepoRoot: '/nope'
		});
		expect(layout.kind).toBe('unavailable');
		expect(layout.reason).toContain('no runtime payload');
		expect(layout.reason).toContain('EVER_WORKS_REPO_ROOT=/nope');
		expect(layout.requiresHostToolchain).toBe(false);
	});

	it('explains a placeholder manifest emitted by an unbundled packaging run', () => {
		const files = {
			[join('/opt/app/resources', BUNDLE_DIR_NAME, BUNDLE_MANIFEST_NAME)]: JSON.stringify({
				schema: 1,
				bundled: false,
				version: '0.1.0',
				generatedAt: '',
				notes: 'platform build output was not staged'
			})
		};
		const layout = resolveRuntimeLayout(ioWith(files), {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar'
		});
		expect(layout.kind).toBe('unavailable');
		expect(layout.reason).toContain('packaged without a runtime payload');
		expect(layout.reason).toContain('platform build output was not staged');
	});

	it('rejects a bundled manifest missing one of the two service entries', () => {
		const files = {
			[join('/opt/app/resources', BUNDLE_DIR_NAME, BUNDLE_MANIFEST_NAME)]: JSON.stringify({
				...manifest,
				web: undefined
			})
		};
		const layout = resolveRuntimeLayout(ioWith(files), {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar'
		});
		expect(layout.kind).toBe('unavailable');
		expect(layout.reason).toContain('missing the api or web entry');
	});
});

describe('toLayoutSummary', () => {
	it('drops the internal manifest but keeps the IPC-visible fields', () => {
		const layout = resolveRuntimeLayout(ioWith(bundledFiles), {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar'
		});
		const summary = toLayoutSummary(layout);
		expect(summary).toEqual({
			kind: 'bundled',
			bundleRoot: '/opt/app/resources/app-bundle',
			bundleVersion: '0.1.0',
			requiresHostToolchain: false
		});
		expect('manifest' in summary).toBe(false);
	});
});

describe('resolveServiceLaunch', () => {
	const io = ioWith(bundledFiles);
	/** A start that moved the web off a busy 3000 (and the API off 3100). */
	const ports = { web: 3001, api: 3101 };

	it('runs bundled services on the app own Node.js runtime — no host toolchain — on the loopback address', () => {
		const layout = resolveRuntimeLayout(io, {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar'
		});
		expect(resolveServiceLaunch('api', layout, io, { nodeExecPath: '/opt/app/everworks', ports })).toEqual({
			command: '/opt/app/everworks',
			args: ['/opt/app/resources/app-bundle/api/dist/main.js'],
			cwd: '/opt/app/resources/app-bundle/api',
			env: { ELECTRON_RUN_AS_NODE: '1', PORT: '3101', API_HOST: '127.0.0.1' },
			// The app binary path has spaces on Windows (`Ever Works Desktop.exe`): no shell.
			shell: false
		});
		// The Next.js standalone server reads PORT and HOSTNAME (`localhost`: see local-ports.ts).
		expect(resolveServiceLaunch('web', layout, io, { nodeExecPath: '/opt/app/everworks', ports })).toEqual({
			command: '/opt/app/everworks',
			args: ['/opt/app/resources/app-bundle/web/apps/web/server.js'],
			cwd: '/opt/app/resources/app-bundle/web/apps/web',
			env: { ELECTRON_RUN_AS_NODE: '1', PORT: '3001', HOSTNAME: 'localhost' },
			shell: false
		});
	});

	it('gives each service its own PORT, over the env file PORT that belongs to the API', () => {
		const layout = resolveRuntimeLayout(io, {
			resourcesPath: '/opt/app/resources',
			appPath: '/opt/app/resources/app.asar'
		});
		const envFile = { PORT: '3100', API_URL: 'http://localhost:3100', HOSTNAME: 'my-laptop' };
		const web = resolveServiceLaunch('web', layout, io, { nodeExecPath: '/opt/app/everworks', ports });
		const api = resolveServiceLaunch('api', layout, io, { nodeExecPath: '/opt/app/everworks', ports });
		// main.ts merges the stack's entries, then a launch's env, over the env file entries.
		const stack = localStackEnvEntries(ports, envFile);
		const webEnv: Record<string, string> = { ...envFile, ...stack, ...web?.env };
		const apiEnv: Record<string, string> = { ...envFile, ...stack, ...api?.env };
		expect(webEnv.PORT).toBe('3001');
		// Over the machine name a shell may export.
		expect(webEnv.HOSTNAME).toBe('localhost');
		expect(apiEnv.PORT).toBe('3101');
		// The web calls the API where the API listens.
		expect(webEnv.API_URL).toBe(`http://${apiEnv.API_HOST}:${apiEnv.PORT}`);
	});

	it('keeps the repo-checkout launch for developer runs, with the same ports and loopback address', () => {
		const repoIo = ioWith({ [join('/repo', REPO_MARKER)]: 'packages:' });
		const layout = resolveRuntimeLayout(repoIo, { appPath: '/repo/apps/desktop' });
		expect(resolveServiceLaunch('api', layout, repoIo, { nodeExecPath: '/bin/electron', ports })).toEqual({
			command: 'pnpm',
			args: ['--filter', 'ever-works-api', 'run', 'dev'],
			cwd: '/repo',
			env: { PORT: '3101', API_HOST: '127.0.0.1' }
		});
		expect(resolveServiceLaunch('web', layout, repoIo, { nodeExecPath: '/bin/electron', ports })).toEqual({
			command: 'pnpm',
			args: ['--filter', 'ever-works-web', 'run', 'dev', '--hostname', 'localhost'],
			cwd: '/repo',
			env: { PORT: '3001', HOSTNAME: 'localhost' }
		});
	});

	it('returns undefined when no runtime is available at all', () => {
		const emptyIo = ioWith({});
		const layout = resolveRuntimeLayout(emptyIo, { appPath: '/nowhere/apps/desktop' });
		expect(layout.kind).toBe('unavailable');
		expect(resolveServiceLaunch('api', layout, emptyIo, { nodeExecPath: '/bin/electron', ports })).toBeUndefined();
	});
});
