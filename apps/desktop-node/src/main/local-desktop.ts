import { normalizeApiUrl, replaceFileAtomically, supportsAtomicWrites, type StateFileSystem } from 'ever-works-node';
import { LOCAL_DESKTOP_API_URL, type ApiHostChoice } from '../shared/ipc-contract';

/**
 * Where the "Local desktop install" API host actually is.
 *
 * Ever Works Desktop (`apps/desktop`) checks its ports at every start of its local stack: when another process holds
 * the API's port (3100 by default) it moves the API to the next free one, and writes the result to its env file
 * (`PORT`, `API_URL`, ...; see `apps/desktop/src/services/local-ports.ts`). Its API listens on 127.0.0.1 only. So
 * this app reads that env file instead of assuming `http://localhost:3100`, and falls back to
 * {@link LOCAL_DESKTOP_API_URL} only when the desktop has written nothing usable.
 *
 * A node enrolled against the local desktop install also follows it later: the choice is kept beside the
 * enrollment ({@link NODE_API_HOST_FILE}, tied to the enrolled node id), and the main process moves the stored API
 * URL when the desktop moved its API (see {@link movedLocalDesktopApiUrl}).
 */

/** The env file Ever Works Desktop keeps in its userData folder (`ever-works-desktop.env` in `apps/desktop`'s main). */
export const DESKTOP_ENV_FILE_NAME = 'ever-works-desktop.env';

/**
 * The folder names Ever Works Desktop's userData may have inside the OS app-data folder (`app.getPath('appData')`).
 * Electron names it after the `productName` of the app's package.json, else its `name`. The desktop's package.json
 * has only `name` (`ever-works-desktop`), in a repo checkout and in the installers alike; the product name is listed
 * too, so that a `productName` added later does not quietly send this lookup back to the fallback.
 */
export const DESKTOP_USER_DATA_DIR_NAMES: readonly string[] = ['ever-works-desktop', 'Ever Works Desktop'];

/** Host the desktop's API is reached at (`LOOPBACK_HOST` in `apps/desktop/src/services/local-ports.ts`). */
const DESKTOP_API_HOST = '127.0.0.1';

/** Loopback hostnames as `URL.hostname` spells them (an IPv6 address keeps its brackets). */
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * Parse the desktop's env file with the rules of the parser that wrote it (`parseEnvFile` in
 * `apps/desktop/src/services/runtime-setup.ts`): blank lines and `#` comments skipped, surrounding double quotes
 * stripped.
 */
export function parseDesktopEnvFile(content: string): Record<string, string> {
	const entries: Record<string, string> = {};
	for (const rawLine of content.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line === '' || line.startsWith('#')) {
			continue;
		}
		const eq = line.indexOf('=');
		if (eq <= 0) {
			continue;
		}
		const key = line.slice(0, eq).trim();
		let value = line.slice(eq + 1).trim();
		if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
			value = value.slice(1, -1);
		}
		entries[key] = value;
	}
	return entries;
}

function parsePort(value: string | undefined): number | undefined {
	if (value === undefined || !/^\d{1,5}$/.test(value.trim())) {
		return undefined;
	}
	const port = Number(value.trim());
	return port >= 1 && port <= 65_535 ? port : undefined;
}

/** An http(s) URL on a loopback host, canonicalized; undefined for anything else. */
function loopbackApiUrl(value: string | undefined): string | undefined {
	if (!value) {
		return undefined;
	}
	try {
		const url = new URL(value.trim());
		if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !LOOPBACK_HOSTNAMES.has(url.hostname)) {
			return undefined;
		}
		return normalizeApiUrl(url.toString());
	} catch {
		return undefined;
	}
}

/**
 * The local API URL a desktop env file names: its `API_URL` when that is a loopback URL (the desktop writes it from
 * the port it picked), else `http://127.0.0.1:<PORT>` (`PORT` is the API's listen port), else undefined. A
 * non-loopback `API_URL` is not this machine's desktop API, so it is never followed.
 */
export function localDesktopApiUrlFromEnv(env: Record<string, string | undefined>): string | undefined {
	const fromApiUrl = loopbackApiUrl(env.API_URL);
	if (fromApiUrl) {
		return fromApiUrl;
	}
	const port = parsePort(env.PORT);
	return port === undefined ? undefined : `http://${DESKTOP_API_HOST}:${port}`;
}

/** Filesystem access for the lookup, injectable so it is testable with fakes. Neither call throws. */
export interface DesktopEnvIo {
	/** The file's text, or undefined when it cannot be read. */
	readFile(filePath: string): string | undefined;
	/** The file's last modification time, or undefined when it does not exist. */
	mtimeMs(filePath: string): number | undefined;
	join(...segments: string[]): string;
}

/** Every place the desktop's env file may be, given the OS app-data folder. */
export function desktopEnvFilePaths(io: Pick<DesktopEnvIo, 'join'>, appDataDir: string): string[] {
	return DESKTOP_USER_DATA_DIR_NAMES.map((dir) => io.join(appDataDir, dir, DESKTOP_ENV_FILE_NAME));
}

/**
 * The API URL Ever Works Desktop wrote, or undefined when it wrote none. When more than one env file names one,
 * the most recently written wins: the desktop rewrites its file whenever a port moves.
 */
export function findLocalDesktopApiUrl(io: DesktopEnvIo, appDataDir: string): string | undefined {
	let best: { url: string; mtimeMs: number } | undefined;
	for (const filePath of desktopEnvFilePaths(io, appDataDir)) {
		const mtimeMs = io.mtimeMs(filePath);
		if (mtimeMs === undefined) {
			continue;
		}
		const content = io.readFile(filePath);
		const url = content === undefined ? undefined : localDesktopApiUrlFromEnv(parseDesktopEnvFile(content));
		if (url && (!best || mtimeMs > best.mtimeMs)) {
			best = { url, mtimeMs };
		}
	}
	return best?.url;
}

/** The local desktop install's API URL: the one the desktop wrote, else {@link LOCAL_DESKTOP_API_URL}. */
export function resolveLocalDesktopApiUrl(io: DesktopEnvIo, appDataDir: string): string {
	return findLocalDesktopApiUrl(io, appDataDir) ?? LOCAL_DESKTOP_API_URL;
}

/**
 * The URL an enrolled node should move to: the desktop's current API URL, when the node was enrolled against the
 * local desktop install and that URL differs from the stored one; undefined when nothing should change. A node
 * enrolled against a self-hosted or cloud API never moves, even to a loopback URL.
 */
export function movedLocalDesktopApiUrl(
	host: ApiHostChoice | undefined,
	storedApiUrl: string,
	currentLocalDesktopApiUrl: string
): string | undefined {
	if (host !== 'local-desktop') {
		return undefined;
	}
	let stored: string;
	let current: string;
	try {
		stored = normalizeApiUrl(storedApiUrl);
		current = normalizeApiUrl(currentLocalDesktopApiUrl);
	} catch {
		return undefined;
	}
	return stored === current ? undefined : current;
}

/** The file beside `node-config.json` that records which API host the node was enrolled against. NOT a secret. */
export const NODE_API_HOST_FILE = 'node-api-host.json';

/** Which API host an enrollment chose, and the node it enrolled. */
export interface ApiHostRecord {
	host: ApiHostChoice;
	nodeId: string;
}

const API_HOST_CHOICES: readonly ApiHostChoice[] = ['local-desktop', 'self-hosted', 'cloud'];

/** A stored or requested host choice, or undefined for anything that is not one. */
export function normalizeApiHostChoice(value: unknown): ApiHostChoice | undefined {
	return API_HOST_CHOICES.find((choice) => choice === value);
}

export type ApiHostFs = StateFileSystem & {
	readFile(filePath: string): Promise<string | null>;
};

/**
 * The host choice stored for the enrolled node `nodeId`, or undefined when there is none: an install enrolled
 * before this file existed, or a record left by an earlier enrollment (another node id), whose choice no longer
 * applies. Either way the stored API URL then stays as it is. Never throws.
 */
export async function loadApiHostChoice(
	fs: ApiHostFs,
	filePath: string,
	nodeId: string
): Promise<ApiHostChoice | undefined> {
	try {
		const raw = await fs.readFile(filePath);
		if (!raw) {
			return undefined;
		}
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) {
			return undefined;
		}
		const record = parsed as Record<string, unknown>;
		return record.nodeId === nodeId ? normalizeApiHostChoice(record.host) : undefined;
	} catch {
		return undefined;
	}
}

/** Record the host choice of a new enrollment, replacing the file atomically like the consents beside it. */
export async function saveApiHostChoice(
	fs: ApiHostFs,
	filePath: string,
	record: ApiHostRecord,
	options: { platform?: string } = {}
): Promise<void> {
	const content = `${JSON.stringify({ version: 1, host: record.host, nodeId: record.nodeId }, null, 2)}\n`;
	if (!supportsAtomicWrites(fs)) {
		// Test doubles only: the real config filesystem always carries the atomic primitives.
		await fs.writeFile(filePath, content);
		return;
	}
	await replaceFileAtomically(fs, filePath, content, {
		...(options.platform ? { platform: options.platform } : {})
	});
}
