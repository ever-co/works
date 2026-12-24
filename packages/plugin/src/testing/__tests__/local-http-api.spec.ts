import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { afterEach, describe, expect, it } from 'vitest';
import { refuseOutsideHosts, startLocalApi, type LocalApi, type LocalApiReply } from '../local-http-api.js';

function readText(response: IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		let text = '';
		response.setEncoding('utf8');
		response.on('data', (part: string) => {
			text += part;
		});
		response.on('end', () => resolve(text));
		response.on('error', reject);
	});
}

function answerOf(request: http.ClientRequest): Promise<string> {
	return new Promise((resolve, reject) => {
		request.on('response', (response) => {
			readText(response).then(resolve, reject);
		});
		request.on('error', reject);
	});
}

describe('startLocalApi', () => {
	let api: LocalApi | undefined;

	afterEach(async () => {
		await api?.close();
		api = undefined;
	});

	it('records each request and answers with the reply it is given', async () => {
		api = await startLocalApi((request): LocalApiReply => {
			if (request.path === '/v1/orders') {
				return { status: 201, body: { id: 'order-1' }, headers: { 'x-request-id': 'req-1' } };
			}
			return { status: 404, body: 'not here', headers: { 'content-type': 'text/plain' } };
		});

		const created = await fetch(`${api.url}/v1/orders?draft=true`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: 'Bearer test-key' },
			body: JSON.stringify({ item: 'seed tray' })
		});
		const missing = await fetch(`${api.url}/v1/nothing`);

		expect(created.status).toBe(201);
		expect(created.headers.get('x-request-id')).toBe('req-1');
		expect(await created.json()).toEqual({ id: 'order-1' });
		expect(missing.status).toBe(404);
		expect(await missing.text()).toBe('not here');
		const [first, second] = api.requests;
		expect(first).toMatchObject({ method: 'POST', path: '/v1/orders', json: { item: 'seed tray' } });
		expect(first.query.get('draft')).toBe('true');
		expect(first.headers.authorization).toBe('Bearer test-key');
		expect(second).toMatchObject({ method: 'GET', path: '/v1/nothing', rawBody: '', json: undefined });
	});

	it('sends bytes as they are', async () => {
		const bytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0xff]);
		api = await startLocalApi(() => ({ body: bytes, headers: { 'content-type': 'application/zip' } }));

		const answer = await fetch(`${api.url}/archive.zip`);

		expect(answer.headers.get('content-type')).toBe('application/zip');
		expect(new Uint8Array(await answer.arrayBuffer())).toEqual(bytes);
	});
});

describe('refuseOutsideHosts', () => {
	it('refuses any host but this machine until it is restored', async () => {
		const api = await startLocalApi(() => ({ body: { ok: true } }));
		const guard = refuseOutsideHosts();
		try {
			await expect(fetch('https://api.example.com/v1/ping')).rejects.toThrow(
				'refused outside host https://api.example.com'
			);
			const local = await fetch(`${api.url}/ping`);
			expect(await local.json()).toEqual({ ok: true });
			expect(guard.refused).toEqual(['https://api.example.com']);
		} finally {
			guard.restore();
			await api.close();
		}
	});

	it('sends a redirected host to the local API, keeping the path and the query', async () => {
		const api = await startLocalApi((request) => ({
			body: { path: request.path, page: request.query.get('page') }
		}));
		const guard = refuseOutsideHosts({ redirect: { 'api.example.com': api.url } });
		try {
			const answer = await fetch('https://api.example.com/v2/orders?page=3', { method: 'DELETE' });
			expect(await answer.json()).toEqual({ path: '/v2/orders', page: '3' });
			expect(api.requests[0].method).toBe('DELETE');
			expect(guard.refused).toEqual([]);
		} finally {
			guard.restore();
			await api.close();
		}
	});

	it('refuses an outside host asked through node:https and lets this machine through node:http', async () => {
		const api = await startLocalApi(() => ({ body: { ok: true } }));
		const guard = refuseOutsideHosts();
		try {
			expect(() => https.get('https://api.example.invalid/v1/ping')).toThrow(
				'refused outside host https://api.example.invalid'
			);
			expect(() => http.request({ hostname: 'hooks.example.invalid', path: '/' })).toThrow(
				'refused outside host http://hooks.example.invalid'
			);
			const local = await answerOf(http.get(`${api.url}/ping`));
			expect(JSON.parse(local)).toEqual({ ok: true });
			expect(guard.refused).toEqual(['https://api.example.invalid', 'http://hooks.example.invalid']);
		} finally {
			guard.restore();
			await api.close();
		}
	});

	it('sends a redirected host asked through node:https to the local API', async () => {
		const api = await startLocalApi((request) => ({
			body: { path: request.path, grant: request.query.get('grant_type'), sent: request.rawBody }
		}));
		const guard = refuseOutsideHosts({ redirect: { 'oauth.example.invalid': api.url } });
		try {
			const request = https.request({
				hostname: 'oauth.example.invalid',
				path: '/oauth/token?grant_type=account_credentials',
				method: 'POST'
			});
			request.end('seed=1');
			const answer = await answerOf(request);
			expect(JSON.parse(answer)).toEqual({ path: '/oauth/token', grant: 'account_credentials', sent: 'seed=1' });
			expect(api.requests[0].method).toBe('POST');
			expect(guard.refused).toEqual([]);
		} finally {
			guard.restore();
			await api.close();
		}
	});

	it('takes every proxy variable out of the environment until it is restored', () => {
		const names = [
			'HTTP_PROXY',
			'HTTPS_PROXY',
			'ALL_PROXY',
			'NO_PROXY',
			'http_proxy',
			'https_proxy',
			'all_proxy',
			'no_proxy'
		];
		const proxy = 'http://proxy.example.invalid:3128';
		const before = names.map((name) => [name, process.env[name]] as const);
		for (const name of names) {
			process.env[name] = proxy;
		}
		try {
			const guard = refuseOutsideHosts();
			expect(names.filter((name) => process.env[name] !== undefined)).toEqual([]);
			guard.restore();
			expect(names.filter((name) => process.env[name] !== proxy)).toEqual([]);
		} finally {
			for (const [name, value] of before) {
				if (value === undefined) {
					delete process.env[name];
				} else {
					process.env[name] = value;
				}
			}
		}
	});
});
