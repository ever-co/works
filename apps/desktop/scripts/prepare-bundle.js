#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';

/**
 * Stage the SELF-CONTAINED runtime payload the installer ships.
 *
 * Before this existed, an installed desktop app still needed the developer's
 * monorepo checkout (plus Node.js and pnpm) on the user's machine: it resolved
 * the repo root two levels above the app and ran `pnpm dev:api` / `pnpm dev:web`
 * from it. That is not something you can hand to a user.
 *
 * This script assembles `apps/desktop/bundle/`:
 *
 *   bundle/
 *     bundle-manifest.json   <- describes what is inside (see runtime-layout.ts)
 *     api/                   <- `pnpm deploy` output: dist/ + production node_modules (hoisted, no links)
 *     web/apps/web/          <- Next.js standalone server + static assets, with the web package's production
 *                               node_modules from a hoisted `pnpm deploy` (no links)
 *
 * electron-builder copies that directory into `resources/app-bundle`, and the
 * app runs both entry points on Electron's own embedded Node.js
 * (`ELECTRON_RUN_AS_NODE`), so the install needs no host toolchain at all.
 *
 * NATIVE MODULES: the API's native dependencies must load in ELECTRON's Node.js,
 * not in the Node.js that ran `pnpm deploy`; the two have different module ABIs
 * (Electron 45: Node 24, ABI 150). Only N-API modules load in both, which is why
 * better-sqlite3 must stay on 13+ (12 was built per ABI and failed to load, so the
 * default embedded-SQLite database could not open). After staging, the script
 * loads each native module with the Electron binary (`ELECTRON_RUN_AS_NODE`) and
 * treats a failure like any other staging failure. A build host on which Electron
 * itself cannot start (a Linux node without GTK/NSS) runs the same check with its
 * own Node.js and warns: equivalent for N-API modules.
 *
 * DEGRADED MODE: when the platform build output is not present (a fast PR
 * packaging run, or a fork that skipped the platform build), the script writes
 * a `bundled: false` manifest and exits 0 with a LOUD warning. Packaging still
 * succeeds — the resulting app simply reports that local-stack mode is
 * unavailable and offers client mode instead. With `--strict` (release builds)
 * any staging failure exits 1 instead, so no installer ships without the runtime.
 *
 * Usage:
 *   node scripts/prepare-bundle.js              # stage everything that is available
 *   node scripts/prepare-bundle.js --strict     # same, but fail instead of degrading
 *   node scripts/prepare-bundle.js --skip       # write a placeholder manifest only
 */

const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DESKTOP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_DIR, '..', '..');
const BUNDLE_DIR = path.join(DESKTOP_DIR, 'bundle');
const MANIFEST_PATH = path.join(BUNDLE_DIR, 'bundle-manifest.json');

const API_ENTRY = path.join('api', 'dist', 'main.js');
const API_CWD = 'api';
/** Next.js standalone keeps the monorepo layout inside the output directory. */
const WEB_ENTRY = path.join('web', 'apps', 'web', 'server.js');
const WEB_CWD = path.join('web', 'apps', 'web');

function log(message) {
	console.log(`[prepare-bundle] ${message}`);
}

function warn(message) {
	// GitHub Actions renders `::warning` in the run summary; harmless locally.
	console.warn(`::warning title=Desktop runtime bundle::${message}`);
	console.warn(`[prepare-bundle] WARNING: ${message}`);
}

function version() {
	try {
		return JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8')).version || '0.0.0';
	} catch {
		return '0.0.0';
	}
}

function writeManifest(manifest) {
	fs.mkdirSync(BUNDLE_DIR, { recursive: true });
	fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, '\t')}\n`, 'utf8');
	log(`wrote ${MANIFEST_PATH}`);
}

function writePlaceholder(notes) {
	writeManifest({
		schema: 1,
		bundled: false,
		version: version(),
		generatedAt: new Date().toISOString(),
		notes
	});
	warn(
		`Packaged WITHOUT a platform runtime: ${notes}. The installer will build, but local-stack mode will be unavailable in the installed app (client mode still works).`
	);
}

function rmrf(target) {
	fs.rmSync(target, { recursive: true, force: true });
}

/**
 * Every symbolic link or junction under `root`, relative to it. The runtime must have none: a Windows installer
 * cannot recreate them, and a junction holds an absolute path to the build machine.
 */
function findLinks(root) {
	const links = [];
	const stack = [root];
	while (stack.length > 0) {
		const dir = stack.pop();
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isSymbolicLink()) {
				links.push(path.relative(root, full));
			} else if (entry.isDirectory()) {
				stack.push(full);
			}
		}
	}
	return links;
}

/**
 * Remove every `node_modules/.bin` directory under `root` and answer how many there were. They hold the packages'
 * command-line shims, which the runtime never runs: the app starts each entry point with Electron's own Node.js. On
 * Linux and macOS pnpm makes those shims symbolic links, which an installer cannot carry (`findLinks`); on Windows
 * they are `.cmd`/`.ps1` files, equally unused.
 */
function removeBinDirs(root) {
	let removed = 0;
	const stack = [root];
	while (stack.length > 0) {
		const dir = stack.pop();
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			// A Dirent does not follow links: a linked directory is not entered (and stays for `findLinks` to report).
			if (!entry.isDirectory()) {
				continue;
			}
			const full = path.join(dir, entry.name);
			if (entry.name === '.bin' && path.basename(dir) === 'node_modules') {
				rmrf(full);
				removed += 1;
			} else {
				stack.push(full);
			}
		}
	}
	return removed;
}

function copyDir(from, to) {
	fs.mkdirSync(path.dirname(to), { recursive: true });
	fs.cpSync(from, to, { recursive: true, dereference: true });
}

/**
 * `pnpm deploy` lifts one workspace package out of the monorepo with its production dependencies — the only
 * supported way to do that with pnpm.
 *
 * `node-linker=hoisted` makes those dependencies a flat tree of real directories. pnpm's default layout is made
 * of links (`node_modules/<pkg>` -> `node_modules/.pnpm/...`), and on Windows those are junctions, which always
 * hold an ABSOLUTE path: an installer built from them pointed at the build machine's checkout
 * (`...\apps\desktop\bundle\api\node_modules\.pnpm\...`) and could not start anywhere else.
 */
function deployPackage(filter, target) {
	// `--legacy` is required by pnpm 10 unless the workspace opts into
	// `inject-workspace-packages`. The deploy follows the workspace's build
	// policy (`pnpm-workspace.yaml`): packages on `onlyBuiltDependencies` run
	// their install scripts, which for bcrypt and node-pty pick the binary they
	// ship for the target platform; better-sqlite3 is on
	// `ignoredBuiltDependencies` and loads its shipped binary without one.
	const args = ['deploy', `--filter=${filter}`, '--prod', '--legacy', '--config.node-linker=hoisted', target];
	// Prefer pnpm's own JS entry (set when this script runs through a pnpm
	// script), started without a shell. Run directly with `node`, the script
	// falls back to `pnpm`, which on Windows is the `pnpm.cmd` shim that only a
	// shell can start: one cmd.exe command line, every argument in double
	// quotes, inside which cmd.exe takes & | < > ^ literally. A `"` or `%` in
	// an argument cannot be quoted for cmd.exe, so such a path is refused.
	const pnpmJs = process.env.npm_execpath;
	if (pnpmJs && pnpmJs.endsWith('.cjs')) {
		execFileSync(process.execPath, [pnpmJs, ...args], { cwd: REPO_ROOT, stdio: 'inherit' });
		return;
	}
	if (process.platform === 'win32') {
		const unsafe = args.find((arg) => /["%]/.test(arg));
		if (unsafe) {
			throw new Error(`cannot pass ${JSON.stringify(unsafe)} to pnpm.cmd through cmd.exe (it holds " or %)`);
		}
		execSync(['pnpm', ...args.map((arg) => `"${arg}"`)].join(' '), { cwd: REPO_ROOT, stdio: 'inherit' });
		return;
	}
	execFileSync('pnpm', args, { cwd: REPO_ROOT, stdio: 'inherit' });
}

function stageApi() {
	const apiDist = path.join(REPO_ROOT, 'apps', 'api', 'dist', 'main.js');
	if (!fs.existsSync(apiDist)) {
		return { ok: false, reason: 'apps/api/dist/main.js is missing — run `pnpm build:api` first' };
	}

	const target = path.join(BUNDLE_DIR, API_CWD);
	rmrf(target);
	try {
		deployPackage('ever-works-api', target);
	} catch (error) {
		return { ok: false, reason: `pnpm deploy of ever-works-api failed: ${error.message}` };
	}

	// `pnpm deploy` copies the package's published files; make sure the built
	// output is present even when `files`/`.npmignore` excluded it.
	const deployedEntry = path.join(target, 'dist', 'main.js');
	if (!fs.existsSync(deployedEntry)) {
		copyDir(path.join(REPO_ROOT, 'apps', 'api', 'dist'), path.join(target, 'dist'));
	}
	if (!fs.existsSync(deployedEntry)) {
		return { ok: false, reason: 'the deployed API package has no dist/main.js' };
	}

	// Plugins are loaded from disk at runtime; ship them next to the API.
	const plugins = path.join(REPO_ROOT, 'plugins');
	if (fs.existsSync(plugins)) {
		copyDir(plugins, path.join(target, 'plugins'));
	}

	const native = verifyNativeModules(target);
	if (!native.ok) {
		return native;
	}
	log(`staged API runtime at ${target}`);
	return { ok: true };
}

/**
 * Native modules the API needs to boot, each with a smoke test that must pass in
 * Electron's Node.js. A module the deployed API does not contain is skipped.
 */
const NATIVE_SMOKE_TESTS = {
	'better-sqlite3':
		"const Database = m; const db = new Database(':memory:'); db.prepare('select 1 as one').get(); db.close();",
	bcrypt: "if (!m.compareSync('desktop', m.hashSync('desktop', 4))) throw new Error('hash mismatch');",
	// Local terminals (pty-local plugin); its binary is loaded on require.
	'@homebridge/node-pty-prebuilt-multiarch': "if (typeof m.spawn !== 'function') throw new Error('no spawn');"
};

/** The Electron binary of the desktop app (`require('electron')` answers its path). */
function electronBinary() {
	const binary = require(require.resolve('electron', { paths: [DESKTOP_DIR] }));
	if (typeof binary !== 'string' || !fs.existsSync(binary)) {
		throw new Error(
			`the Electron binary is not installed (${binary}); run \`node node_modules/electron/install.js\` in apps/desktop`
		);
	}
	return binary;
}

/** Load every native module of the deployed API in Electron's Node.js, the runtime the installed app uses. */
function verifyNativeModules(apiDir) {
	let binary;
	try {
		binary = electronBinary();
	} catch (error) {
		return { ok: false, reason: `cannot check the native modules: ${error.message}` };
	}
	let runtime = "Electron's Node.js";
	const run = (script, cwd) =>
		execFileSync(binary, ['-e', script], {
			cwd,
			env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
			stdio: ['ignore', 'pipe', 'pipe']
		});
	const firstLines = (error) =>
		String(error.stderr || error.message)
			.trim()
			.split('\n')
			.slice(0, 3)
			.join(' ');
	// Electron links the desktop libraries (GTK, NSS) even when it runs as Node.js, so a minimal Linux build host may
	// not start it at all. That says nothing about the modules: check them with this host's Node.js instead. For the
	// N-API modules the API ships (see NATIVE MODULES above) that is the same test, since N-API binaries do not depend
	// on the Node.js version; a module tied to one ABI would pass here and still fail in Electron.
	try {
		run('0', apiDir);
	} catch (error) {
		runtime = `the build host's Node.js ${process.version}`;
		const reason = `Electron cannot run on this build host (${firstLines(error)}); native modules checked with ${runtime}`;
		console.warn(`::warning title=Desktop runtime bundle::${reason}`);
		log(`WARNING: ${reason}`);
		binary = process.execPath;
	}
	const failures = [];
	for (const [name, smoke] of Object.entries(NATIVE_SMOKE_TESTS)) {
		if (!fs.existsSync(path.join(apiDir, 'node_modules', name, 'package.json'))) {
			continue;
		}
		// Resolved from the deployed tree itself, never from wherever this script runs.
		const script = `const m = require(require.resolve(${JSON.stringify(name)}, { paths: [${JSON.stringify(apiDir)}] })); ${smoke}`;
		try {
			run(script, apiDir);
			log(`native module ${name} loads in ${runtime}`);
		} catch (error) {
			failures.push(`${name} (${firstLines(error)})`);
		}
	}
	if (failures.length > 0) {
		return {
			ok: false,
			reason: `native modules do not load in ${runtime}: ${failures.join('; ')}`
		};
	}
	return { ok: true };
}

function stageWeb() {
	const standalone = path.join(REPO_ROOT, 'apps', 'web', '.next', 'standalone');
	const serverEntry = path.join(standalone, 'apps', 'web', 'server.js');
	if (!fs.existsSync(serverEntry)) {
		return {
			ok: false,
			reason: 'apps/web/.next/standalone/apps/web/server.js is missing — build the web app with NEXT_BUILD_OUTPUT=standalone'
		};
	}

	const target = path.join(BUNDLE_DIR, 'web');
	rmrf(target);
	// From the standalone output only the server (`server.js`, `.next/`, `package.json`) is taken. Its traced
	// `node_modules` copies pnpm's links as they are, which on Windows are junctions to the checkout's own store
	// (`apps/web/node_modules/next` -> `<repo>/node_modules/.pnpm/next@.../node_modules/next`); dereferenced, a
	// package loses the siblings it resolves its own dependencies from (`next` could not find `@swc/helpers`).
	// The dependencies come from a hoisted deploy of the web package instead: real directories, no links.
	const webDir = path.join(BUNDLE_DIR, WEB_CWD);
	const standaloneWeb = path.join(standalone, 'apps', 'web');
	fs.mkdirSync(webDir, { recursive: true });
	fs.cpSync(standaloneWeb, webDir, {
		recursive: true,
		dereference: true,
		filter: (source) => path.relative(standaloneWeb, source).split(path.sep)[0] !== 'node_modules'
	});
	const deployDir = path.join(BUNDLE_DIR, '.web-deploy');
	rmrf(deployDir);
	try {
		deployPackage('ever-works-web', deployDir);
	} catch (error) {
		return { ok: false, reason: `pnpm deploy of ever-works-web failed: ${error.message}` };
	}
	fs.renameSync(path.join(deployDir, 'node_modules'), path.join(webDir, 'node_modules'));
	rmrf(deployDir);

	// The standalone server does not include the static assets or `public/`.
	const staticFrom = path.join(REPO_ROOT, 'apps', 'web', '.next', 'static');
	if (fs.existsSync(staticFrom)) {
		copyDir(staticFrom, path.join(target, 'apps', 'web', '.next', 'static'));
	}
	const publicFrom = path.join(REPO_ROOT, 'apps', 'web', 'public');
	if (fs.existsSync(publicFrom)) {
		copyDir(publicFrom, path.join(target, 'apps', 'web', 'public'));
	}
	log(`staged web runtime at ${target}`);
	return { ok: true };
}

function main() {
	const skip = process.argv.includes('--skip');
	const strict = process.argv.includes('--strict');
	log(`repo root: ${REPO_ROOT}`);
	log(`bundle dir: ${BUNDLE_DIR} (${os.platform()})`);

	if (skip) {
		rmrf(BUNDLE_DIR);
		writePlaceholder('staging was explicitly skipped (--skip)');
		return;
	}

	const fail = (reason) => {
		if (strict) {
			console.error(`::error title=Desktop runtime bundle::${reason}`);
			console.error(`[prepare-bundle] ERROR (--strict): ${reason}`);
			process.exitCode = 1;
			return;
		}
		// A half-staged runtime is dead weight in the installer.
		rmrf(BUNDLE_DIR);
		writePlaceholder(reason);
	};

	const api = stageApi();
	if (!api.ok) {
		fail(api.reason);
		return;
	}
	const web = stageWeb();
	if (!web.ok) {
		fail(web.reason);
		return;
	}
	const binDirs = removeBinDirs(BUNDLE_DIR);
	if (binDirs > 0) {
		log(
			`removed ${binDirs} node_modules/.bin director${binDirs === 1 ? 'y' : 'ies'} (command-line shims the runtime never runs)`
		);
	}
	const links = findLinks(BUNDLE_DIR);
	if (links.length > 0) {
		fail(
			`the runtime holds ${links.length} symbolic link(s) or junction(s), which installers cannot carry (first ${Math.min(links.length, 10)}: ${links
				.slice(0, 10)
				.join(', ')})`
		);
		return;
	}

	writeManifest({
		schema: 1,
		bundled: true,
		version: version(),
		generatedAt: new Date().toISOString(),
		api: { entry: API_ENTRY.split(path.sep).join('/'), cwd: API_CWD },
		web: { entry: WEB_ENTRY.split(path.sep).join('/'), cwd: WEB_CWD.split(path.sep).join('/') }
	});
	log('runtime bundle is complete — the installer will be self-contained.');
}

main();
