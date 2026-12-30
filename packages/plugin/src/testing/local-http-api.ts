import http, {
	createServer,
	type ClientRequest,
	type IncomingHttpHeaders,
	type IncomingMessage,
	type RequestOptions,
	type Server
} from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { urlToHttpOptions } from 'node:url';

/** One request the local API received, as the installed client sent it. */
export interface LocalApiRequest {
	method: string;
	/** Path without the query string, e.g. `/v3/messages`. */
	path: string;
	query: URLSearchParams;
	headers: IncomingHttpHeaders;
	/** The body exactly as sent (JSON, form or multipart text). */
	rawBody: string;
	/** The body parsed as JSON, or `undefined` when it is empty or not JSON. */
	json: unknown;
}

/** What the local API answers. A string or bytes are sent as they are, anything else as JSON. */
export interface LocalApiReply {
	status?: number;
	body?: unknown;
	headers?: Record<string, string>;
}

export interface LocalApi {
	/** Base URL to point the client at, e.g. `http://127.0.0.1:53817`. */
	url: string;
	/** Every request received so far, oldest first. */
	requests: LocalApiRequest[];
	close(): Promise<void>;
}

function readRawBody(request: IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		const parts: Buffer[] = [];
		request.on('data', (part: Buffer) => {
			parts.push(part);
		});
		request.on('end', () => {
			resolve(Buffer.concat(parts).toString('utf8'));
		});
		request.on('error', reject);
	});
}

function parseJson(text: string): unknown {
	if (text.length === 0) {
		return undefined;
	}
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

async function recordRequest(request: IncomingMessage): Promise<LocalApiRequest> {
	const url = new URL(request.url ?? '/', 'http://127.0.0.1');
	const rawBody = await readRawBody(request);
	return {
		method: request.method ?? '',
		path: url.pathname,
		query: url.searchParams,
		headers: request.headers,
		rawBody,
		json: parseJson(rawBody)
	};
}

function encodeBody(body: unknown): string | Uint8Array {
	if (body === undefined) {
		return '';
	}
	if (typeof body === 'string') {
		return body;
	}
	if (body instanceof Uint8Array) {
		return body;
	}
	return JSON.stringify(body);
}

/**
 * Starts an HTTP server on 127.0.0.1 that records each request and answers with `answer`.
 *
 * A spec points the installed client (not a double) at `url`, so the client's own request
 * building and answer parsing run. That is what catches a client update that renamed a method
 * or changed an answer, which a double written against the plugin's own types never sees.
 */
export async function startLocalApi(
	answer: (request: LocalApiRequest) => LocalApiReply | Promise<LocalApiReply>
): Promise<LocalApi> {
	const requests: LocalApiRequest[] = [];
	const server: Server = createServer((request, response) => {
		void (async () => {
			const recorded = await recordRequest(request);
			requests.push(recorded);
			let reply: LocalApiReply;
			try {
				reply = await answer(recorded);
			} catch (error) {
				// A failing answer must not leave the client waiting until its own timeout.
				reply = { status: 500, body: { error: String(error) } };
			}
			const headers = { 'content-type': 'application/json', ...reply.headers };
			response.writeHead(reply.status ?? 200, headers);
			response.end(encodeBody(reply.body));
		})();
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}`,
		requests,
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			})
	};
}

/** What `fetch` takes as its first argument: a URL string, a `URL` or a `Request`. */
type FetchInput = Parameters<typeof fetch>[0];

function requestUrl(input: FetchInput): URL {
	if (input instanceof Request) {
		return new URL(input.url);
	}
	return new URL(input.toString());
}

export interface OutsideHostsOptions {
	/**
	 * Hosts a client sends to with no way to change its base URL, mapped to the local API that
	 * answers in their place, e.g. `{ 'api.postmarkapp.com': api.url }`. Path and query are kept.
	 */
	redirect?: Record<string, string>;
}

function redirectedRequest(input: FetchInput, url: URL, base: string): FetchInput {
	const target = new URL(`${url.pathname}${url.search}`, base).toString();
	if (input instanceof Request) {
		return new Request(target, input);
	}
	return target;
}

/** Environment variables an HTTP client reads to send through a proxy instead of to the host itself. */
const PROXY_VARIABLES = [
	'HTTP_PROXY',
	'HTTPS_PROXY',
	'ALL_PROXY',
	'NO_PROXY',
	'http_proxy',
	'https_proxy',
	'all_proxy',
	'no_proxy'
] as const;

function takeOutProxyVariables(): () => void {
	const saved = PROXY_VARIABLES.map((name) => [name, process.env[name]] as const);
	for (const name of PROXY_VARIABLES) {
		delete process.env[name];
	}
	return () => {
		for (const [name, value] of saved) {
			if (value !== undefined) {
				process.env[name] = value;
			}
		}
	};
}

type ResponseListener = (response: IncomingMessage) => void;
type NodeRequest = (...args: unknown[]) => ClientRequest;

interface NodeRequestCall {
	options: RequestOptions;
	callback?: ResponseListener;
}

/** Reads the three forms `node:http` takes: `(options, cb)`, `(url, cb)` and `(url, options, cb)`. */
function nodeRequestCall(args: unknown[]): NodeRequestCall {
	const [first, second, third] = args;
	const callback = [second, third].find((arg) => typeof arg === 'function') as ResponseListener | undefined;
	const startsWithUrl = typeof first === 'string' || first instanceof URL;
	if (!startsWithUrl) {
		return { options: (first ?? {}) as RequestOptions, callback };
	}
	const urlOptions = urlToHttpOptions(new URL(String(first)));
	const hasOptions = typeof second === 'object' && second !== null;
	if (!hasOptions) {
		return { options: urlOptions, callback };
	}
	return { options: { ...urlOptions, ...(second as RequestOptions) }, callback };
}

function nodeRequestHostname(options: RequestOptions): string {
	const hostname = options.hostname ?? options.host ?? 'localhost';
	return hostname.replace(/^\[|\]$/g, '');
}

/** The same request, sent to the local API: its protocol, host and port, the path and the rest kept. */
function localApiOptions(options: RequestOptions, localBase: URL): RequestOptions {
	return {
		...options,
		protocol: localBase.protocol,
		hostname: localBase.hostname,
		host: localBase.hostname,
		port: localBase.port,
		agent: undefined
	};
}

function guardNodeRequests(redirect: Record<string, string>, refused: string[]): () => void {
	const originals = {
		httpRequest: http.request,
		httpGet: http.get,
		httpsRequest: https.request,
		httpsGet: https.get
	};
	function originalFor(protocol: string): NodeRequest {
		if (protocol === 'https:') {
			return originals.httpsRequest as NodeRequest;
		}
		return originals.httpRequest as NodeRequest;
	}
	function guarded(original: NodeRequest, defaultProtocol: string): NodeRequest {
		return (...args: unknown[]) => {
			const { options, callback } = nodeRequestCall(args);
			const hostname = nodeRequestHostname(options);
			const localBase = redirect[hostname];
			if (localBase) {
				const local = new URL(localBase);
				const sendLocally = originalFor(local.protocol);
				return sendLocally(localApiOptions(options, local), callback);
			}
			if (hostname !== '127.0.0.1') {
				const origin = `${options.protocol ?? defaultProtocol}//${hostname}`;
				refused.push(origin);
				throw new TypeError(`refused outside host ${origin}`);
			}
			return original(...args);
		};
	}
	function sentAtOnce(request: NodeRequest): NodeRequest {
		return (...args: unknown[]) => {
			const sent = request(...args);
			sent.end();
			return sent;
		};
	}
	const httpRequest = guarded(originals.httpRequest as NodeRequest, 'http:');
	const httpsRequest = guarded(originals.httpsRequest as NodeRequest, 'https:');
	http.request = httpRequest as typeof http.request;
	http.get = sentAtOnce(httpRequest) as typeof http.get;
	https.request = httpsRequest as typeof https.request;
	https.get = sentAtOnce(httpsRequest) as typeof https.get;
	return () => {
		http.request = originals.httpRequest;
		http.get = originals.httpGet;
		https.request = originals.httpsRequest;
		https.get = originals.httpsGet;
	};
}

/**
 * Makes the global `fetch` and the `request` and `get` of `node:http` and `node:https` refuse every
 * host other than 127.0.0.1 until `restore` is called, so a client spec never reaches a real service
 * through a version check, usage reporting or a wrong base URL. A host listed in `redirect` goes to
 * its local API instead. The proxy variables leave the environment meanwhile, so a client that reads
 * them still sends to the host it was given. Clients that open their own sockets, such as gRPC over
 * HTTP/2, are not covered; point them at a local server instead.
 */
export function refuseOutsideHosts(options: OutsideHostsOptions = {}): { refused: string[]; restore: () => void } {
	const original = globalThis.fetch;
	const refused: string[] = [];
	const redirect = options.redirect ?? {};
	const restoreProxyVariables = takeOutProxyVariables();
	const restoreNodeRequests = guardNodeRequests(redirect, refused);
	globalThis.fetch = (async (input: FetchInput, init?: RequestInit) => {
		const url = requestUrl(input);
		const localBase = redirect[url.hostname];
		if (localBase) {
			return original(redirectedRequest(input, url, localBase), init);
		}
		if (url.hostname !== '127.0.0.1') {
			refused.push(url.origin);
			throw new TypeError(`refused outside host ${url.origin}`);
		}
		return original(input, init);
	}) as typeof fetch;
	return {
		refused,
		restore: () => {
			globalThis.fetch = original;
			restoreNodeRequests();
			restoreProxyVariables();
		}
	};
}
