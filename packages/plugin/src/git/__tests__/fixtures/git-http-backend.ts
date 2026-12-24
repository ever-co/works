import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';

/**
 * `git http-backend` behind a local HTTP server: the bare repositories under `gitRoot` are served at
 * `http://127.0.0.1:<port>/<path>`, fetch and push alike. Needs the `git` binary.
 */
export function serveGitHttpBackend(gitRoot: string): Promise<Server> {
	const instance = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => {
			const body = Buffer.concat(chunks);
			const url = new URL(req.url ?? '/', 'http://127.0.0.1');
			const child = spawn('git', ['http-backend'], {
				env: {
					...process.env,
					GIT_PROJECT_ROOT: gitRoot,
					GIT_HTTP_EXPORT_ALL: '1',
					PATH_INFO: url.pathname,
					REQUEST_METHOD: req.method ?? 'GET',
					QUERY_STRING: url.search.replace(/^\?/, ''),
					CONTENT_TYPE: req.headers['content-type'] ?? '',
					HTTP_CONTENT_ENCODING: String(req.headers['content-encoding'] ?? ''),
					CONTENT_LENGTH: String(body.length),
					REMOTE_USER: 'spec',
					REMOTE_ADDR: '127.0.0.1',
					SERVER_PROTOCOL: 'HTTP/1.1',
					SERVER_NAME: '127.0.0.1'
				}
			});
			const out: Buffer[] = [];
			child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
			child.on('close', () => {
				const buffer = Buffer.concat(out);
				const crlf = buffer.indexOf('\r\n\r\n');
				const at = crlf !== -1 ? crlf : buffer.indexOf('\n\n');
				let status = 200;
				const headers: Record<string, string> = {};
				for (const line of buffer.subarray(0, at).toString('utf8').split(/\r?\n/)) {
					const colon = line.indexOf(':');
					if (colon === -1) continue;
					const key = line.slice(0, colon).trim().toLowerCase();
					const value = line.slice(colon + 1).trim();
					if (key === 'status') status = Number.parseInt(value, 10);
					else headers[key] = value;
				}
				res.writeHead(status, headers);
				res.end(buffer.subarray(at + (crlf !== -1 ? 4 : 2)));
			});
			child.stdin.end(body);
		});
	});
	return new Promise((resolve) => instance.listen(0, '127.0.0.1', () => resolve(instance)));
}
