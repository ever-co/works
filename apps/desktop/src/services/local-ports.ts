import * as net from 'node:net';
import type { ServiceId } from '../shared/ipc-contract';

/**
 * Ports and addresses of the local stack (the supervised API + web).
 *
 * Both services listen on a loopback address only and are reached at it: a desktop install must not expose its
 * API to the LAN, and the users of a desktop app are often developers whose own dev server already holds the
 * default port. Before this module the web always took port 3000 and both services bound `0.0.0.0`; with a dev
 * server on 3000, Windows let both processes listen there and the desktop window reached the dev server.
 *
 * At every start the desktop checks that the configured ports are free (see {@link probeLoopbackPort}), moves a
 * busy one to the next free port, writes the result back to the env file, and hands every consumer the same
 * values: the window URL, each service's listen address, the API URL the web calls, and the API's CORS origins.
 *
 * Two hosts, on purpose:
 * - The API listens on, and is reached at, `127.0.0.1`.
 * - The web listens on, and is reached at, `localhost` (a loopback address: `::1` or `127.0.0.1`, whichever the OS
 *   lists first). Next.js cannot run on `127.0.0.1`: its proxy (middleware) sees every loopback request as
 *   `localhost` (`NextURL` normalizes `127.x` and `[::1]`), so next-intl's locale rewrite comes back as
 *   `http://localhost:<port>/en/...`, while the router compares it with an origin built from the configured
 *   hostname. A `127.0.0.1` origin makes the rewrite look external, Next proxies it to itself, and `/login`
 *   redirects to itself forever (Next 16.5, measured on the staged bundle). `localhost` is the hostname Next itself
 *   uses for `0.0.0.0`, so both sides agree.
 */

/** Where the API listens and is reached. */
export const LOOPBACK_HOST = '127.0.0.1';

/** Where the web listens and is reached (see above for why it is not {@link LOOPBACK_HOST}). */
export const WEB_HOSTNAME = 'localhost';

/** Env key the API reads for its listen address (`apps/api/src/config/listen-address.ts`). */
export const API_HOST_ENV_KEY = 'API_HOST';

/** Env key the Next.js standalone server reads for its listen address (`next dev` / `next start` take `--hostname`). */
export const WEB_HOST_ENV_KEY = 'HOSTNAME';

export interface LocalPorts {
	web: number;
	api: number;
}

export const DEFAULT_LOCAL_PORTS: Readonly<LocalPorts> = Object.freeze({ web: 3000, api: 3100 });

/** How many ports above a busy one are tried before asking the OS for any free port. */
export const DEFAULT_PORT_SEARCH_SPAN = 20;

/** The URL the desktop window opens and polls. */
export function webAppUrl(ports: LocalPorts): string {
	return `http://${WEB_HOSTNAME}:${ports.web}`;
}

export function apiUrl(ports: LocalPorts): string {
	return `http://${LOOPBACK_HOST}:${ports.api}`;
}

export function apiHealthUrl(ports: LocalPorts): string {
	return `${apiUrl(ports)}/api/health`;
}

/** Both origins the local stack serves, for the window's navigation allow-list. */
export function localOrigins(ports: LocalPorts): string[] {
	return [webAppUrl(ports), apiUrl(ports)];
}

function parsePort(value: string | undefined): number | undefined {
	if (value === undefined || !/^\d{1,5}$/.test(value.trim())) {
		return undefined;
	}
	const port = Number(value.trim());
	return port >= 1 && port <= 65_535 ? port : undefined;
}

// `URL.hostname` keeps the brackets of an IPv6 address: `new URL('http://[::1]:3000').hostname === '[::1]'`.
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

function loopbackUrl(value: string | undefined): URL | undefined {
	if (!value) {
		return undefined;
	}
	try {
		const url = new URL(value.trim());
		return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTNAMES.has(url.hostname)
			? url
			: undefined;
	} catch {
		return undefined;
	}
}

/**
 * The ports the env file asks for. `PORT` is the API's (the API reads it, and the web is given its own); the web's
 * is the port of `WEB_URL`, which is where the desktop persists it. Anything missing or unusable falls back to the
 * defaults.
 */
export function configuredLocalPorts(env: Record<string, string | undefined>): LocalPorts {
	const webUrlPort = loopbackUrl(env.WEB_URL)?.port;
	return {
		web: parsePort(webUrlPort) ?? DEFAULT_LOCAL_PORTS.web,
		api: parsePort(env.PORT) ?? DEFAULT_LOCAL_PORTS.api
	};
}

/**
 * `ALLOWED_ORIGINS` for the API: the web's origin in its loopback spellings, plus every origin of the existing value
 * that is not a loopback one (an operator's own additions survive; a loopback origin from an earlier port does not).
 */
export function allowedOriginsValue(ports: LocalPorts, existing: string | undefined): string {
	const kept = (existing ?? '')
		.split(',')
		.map((origin) => origin.trim())
		.filter((origin) => origin !== '' && !loopbackUrl(origin));
	const local = [webAppUrl(ports), `http://127.0.0.1:${ports.web}`, `http://[::1]:${ports.web}`];
	return [...new Set([...local, ...kept])].join(',');
}

/**
 * The env entries both services read for the stack's URLs and ports, persisted to the env file and passed to both
 * processes. The desktop owns these keys in local-stack mode: they are rewritten whenever a port moves.
 *
 * - `PORT`: the API's listen port (the web gets its own, see {@link serviceListenEnv}).
 * - `API_URL` / `NEXT_PUBLIC_API_URL`: where the web reaches the API (`apps/web/src/lib/constants.ts`).
 * - `WEB_URL` / `NEXT_PUBLIC_WEB_URL`: the web's own origin, which the API also uses for links and OAuth callbacks.
 * - `ALLOWED_ORIGINS`: the API's CORS allow-list (see {@link allowedOriginsValue}).
 */
export function localStackEnvEntries(
	ports: LocalPorts,
	existing: Record<string, string | undefined> = {}
): Record<string, string> {
	const api = apiUrl(ports);
	const web = webAppUrl(ports);
	return {
		PORT: String(ports.api),
		API_URL: api,
		NEXT_PUBLIC_API_URL: api,
		WEB_URL: web,
		NEXT_PUBLIC_WEB_URL: web,
		ALLOWED_ORIGINS: allowedOriginsValue(ports, existing.ALLOWED_ORIGINS)
	};
}

/**
 * A service's own listen address. Both services receive the env file, whose `PORT` is the API's: the web needs its
 * own value or it would try to bind the API's port. These win over the env file and the desktop's own environment
 * (a shell may export `HOSTNAME` as the machine's name).
 */
export function serviceListenEnv(id: ServiceId, ports: LocalPorts): Record<string, string> {
	return id === 'api'
		? { PORT: String(ports.api), [API_HOST_ENV_KEY]: LOOPBACK_HOST }
		: { PORT: String(ports.web), [WEB_HOST_ENV_KEY]: WEB_HOSTNAME };
}

/** Answers whether a port can be used: true when free. */
export type PortProbe = (port: number) => Promise<boolean>;

export interface PickLocalPortsOptions {
	probe: PortProbe;
	/** A port the OS picks (`listen(0)`), tried when no port near the preferred one is free. */
	ephemeralPort?: () => Promise<number>;
	span?: number;
}

export interface PortMove {
	service: ServiceId;
	from: number;
	to: number;
}

export interface PickedLocalPorts {
	ports: LocalPorts;
	/** The services whose configured port was busy, and where they went. */
	moved: PortMove[];
}

async function pickPort(
	preferred: number,
	taken: ReadonlySet<number>,
	options: PickLocalPortsOptions
): Promise<number> {
	const span = options.span ?? DEFAULT_PORT_SEARCH_SPAN;
	for (let port = preferred; port <= Math.min(preferred + span, 65_535); port += 1) {
		if (!taken.has(port) && (await options.probe(port))) {
			return port;
		}
	}
	if (options.ephemeralPort) {
		// The OS answers with a port that was free when it said so; another process can take it before the probe
		// (or before the service binds it). The probe catches the first case, and a few attempts absorb it.
		for (let attempt = 0; attempt < 5; attempt += 1) {
			const port = await options.ephemeralPort();
			if (!taken.has(port) && (await options.probe(port))) {
				return port;
			}
		}
	}
	throw new Error(`no free port for the local stack at ${preferred}-${preferred + span} or from the OS`);
}

/**
 * Keep each configured port when it is free, otherwise take the next free one (then any the OS offers). The web
 * is placed first, since its port is the one users see; the API never takes the web's port.
 */
export async function pickLocalPorts(
	configured: LocalPorts,
	options: PickLocalPortsOptions
): Promise<PickedLocalPorts> {
	const web = await pickPort(configured.web, new Set(), options);
	const api = await pickPort(configured.api, new Set([web]), options);
	const moved: PortMove[] = [];
	if (web !== configured.web) {
		moved.push({ service: 'web', from: configured.web, to: web });
	}
	if (api !== configured.api) {
		moved.push({ service: 'api', from: configured.api, to: api });
	}
	return { ports: { web, api }, moved };
}

/** Bind errors that mean the port cannot be used. Others (no IPv6 on this host) say nothing about the port. */
const BUSY_BIND_CODES = new Set(['EADDRINUSE', 'EACCES']);

/** Loopback addresses a connect probe tries: something answering on either means the port is taken. */
export const CONNECT_PROBE_HOSTS = ['127.0.0.1', '::1'] as const;

/**
 * Addresses a bind probe tries. `::` is dual-stack, so it also collides with any IPv4 listener on the port, which
 * is the only bind that catches a wildcard listener on Windows: there a second `0.0.0.0` (or `127.0.0.1`) bind next
 * to another process's `0.0.0.0` listener succeeds, which is how the desktop's web once shared port 3000 with a dev
 * server.
 */
export const BIND_PROBE_HOSTS = ['127.0.0.1', '0.0.0.0', '::1', '::'] as const;

function connects(host: string, port: number, timeoutMs: number): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = net.connect({ host, port });
		const finish = (answer: boolean): void => {
			clearTimeout(timer);
			socket.destroy();
			resolve(answer);
		};
		// A loopback listener accepts in milliseconds; silence is no listener.
		const timer = setTimeout(() => finish(false), timeoutMs);
		socket.once('connect', () => finish(true));
		socket.once('error', () => finish(false));
	});
}

function bindFails(host: string, port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const server = net.createServer();
		server.once('error', (error: NodeJS.ErrnoException) => resolve(BUSY_BIND_CODES.has(error.code ?? '')));
		server.listen({ host, port, ipv6Only: false }, () => server.close(() => resolve(false)));
	});
}

export interface LoopbackProbeOptions {
	connectTimeoutMs?: number;
}

/**
 * Whether nothing on this machine holds `port`: nothing answers on the loopback addresses, and the port can be
 * bound on each of {@link BIND_PROBE_HOSTS}. Both checks are needed: a connect finds a listener whatever it bound,
 * and a bind finds a port reserved without a listener (Windows' excluded port ranges answer `EACCES`).
 */
export async function probeLoopbackPort(port: number, options: LoopbackProbeOptions = {}): Promise<boolean> {
	const timeoutMs = options.connectTimeoutMs ?? 1_000;
	const answers = await Promise.all(CONNECT_PROBE_HOSTS.map((host) => connects(host, port, timeoutMs)));
	if (answers.some(Boolean)) {
		return false;
	}
	for (const host of BIND_PROBE_HOSTS) {
		if (await bindFails(host, port)) {
			return false;
		}
	}
	return true;
}

/** A port the OS considers free on the loopback address right now. */
export function ephemeralLoopbackPort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once('error', reject);
		server.listen({ host: LOOPBACK_HOST, port: 0 }, () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			server.close(() => (port > 0 ? resolve(port) : reject(new Error('the OS assigned no port'))));
		});
	});
}
