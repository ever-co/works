import { afterEach, describe, expect, it } from 'vitest';
import { refuseOutsideHosts, startLocalApi, type LocalApi, type LocalApiReply } from '../local-http-api.js';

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
});
