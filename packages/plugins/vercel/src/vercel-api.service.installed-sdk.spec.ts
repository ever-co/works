/**
 * The Vercel API service through the installed `@vercel/sdk`, against a local HTTP server that
 * answers like the Vercel REST API. `vercel-api.service.spec.ts` replaces the SDK with a double, so
 * only this suite sees an SDK update that changes a path, a query, the check of an answer or how a
 * refusal is reported. Short answers fail the SDK's answer check on purpose for projects and
 * deployments: the service reads them from the error then, as it does for Vercel's real answers.
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { VercelApiService } from './vercel-api.service.js';

const TOKEN = 'test-token';

const REFUSED: LocalApiReply = {
	status: 403,
	body: { error: { code: 'forbidden', message: 'Not authorized', invalidToken: true } }
};

function vercelApi(request: LocalApiRequest): LocalApiReply {
	if (request.path === '/v2/user') {
		return { body: { user: { id: 'usr_1', email: 'rosa@example.com', name: 'Rosa Diaz', username: 'rosa' } } };
	}
	if (request.path === '/v10/projects') {
		return { body: { projects: [{ id: 'prj_1', name: 'garden-club' }], pagination: { count: 1 } } };
	}
	if (request.path === '/v9/projects/prj_1/domains') {
		const domain = { projectId: 'prj_1', verified: true, createdAt: 1, updatedAt: 1 };
		return {
			body: {
				domains: [
					{ ...domain, name: 'garden-club.vercel.app', apexName: 'vercel.app' },
					{ ...domain, name: 'garden.example.com', apexName: 'example.com' }
				],
				pagination: { count: 2, next: null, prev: null }
			}
		};
	}
	if (request.path === '/v7/deployments') {
		return {
			body: {
				deployments: [
					{ uid: 'dpl_1', name: 'garden-club', url: 'garden-club-abc.vercel.app', readyState: 'READY' }
				]
			}
		};
	}
	if (request.path === '/v10/projects/prj_1/domains' && request.method === 'POST') {
		return {
			body: {
				name: 'shop.example.com',
				apexName: 'example.com',
				projectId: 'prj_1',
				verified: false,
				verification: [
					{
						type: 'TXT',
						domain: '_vercel.example.com',
						value: 'vc-domain-verify=shop.example.com,4f2a',
						reason: 'pending_domain_verification'
					}
				]
			}
		};
	}
	return { status: 404, body: { error: { code: 'not_found', message: 'Not found' } } };
}

describe('VercelApiService through the installed Vercel SDK', () => {
	let api: LocalApi;
	let outside: ReturnType<typeof refuseOutsideHosts>;

	// The service loads the SDK on its first call. On a busy machine that alone can take longer than
	// a test may, so it happens before the first test.
	beforeAll(async () => {
		await import('@vercel/sdk');
	}, 60_000);

	afterEach(async () => {
		outside.restore();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		outside = refuseOutsideHosts({ redirect: { 'api.vercel.com': api.url } });
	}

	it('reads the account of the token', async () => {
		await serve(vercelApi);

		const user = await new VercelApiService().validateToken(TOKEN);

		expect(user).toEqual({ id: 'usr_1', email: 'rosa@example.com', name: 'Rosa Diaz', username: 'rosa' });
		expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/v2/user' });
		expect(api.requests[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
		expect(outside.refused).toEqual([]);
	});

	it('answers no account when Vercel refuses the token', async () => {
		await serve(() => REFUSED);

		const user = await new VercelApiService().validateToken(TOKEN);

		expect(user).toBeNull();
	});

	it('finds the project of a team with its own domain and the state of its last deployment', async () => {
		await serve(vercelApi);

		const lookup = await new VercelApiService().lookupProject('garden-club', TOKEN, 'garden-team');

		expect(lookup).toMatchObject({
			found: true,
			project: { id: 'prj_1', name: 'garden-club' },
			website: 'https://garden.example.com',
			deploymentState: 'READY'
		});
		const [projects, domains, deployments] = api.requests;
		expect(projects.query.get('search')).toBe('garden-club');
		expect(projects.query.get('slug')).toBe('garden-team');
		expect(domains.query.get('slug')).toBe('garden-team');
		expect(deployments.query.get('projectId')).toBe('prj_1');
		expect(deployments.query.get('limit')).toBe('1');
	});

	it('adds a domain to the project and reads the record it waits for', async () => {
		await serve(vercelApi);

		const added = await new VercelApiService().addProjectDomain('prj_1', 'shop.example.com', TOKEN, 'garden-team');

		expect(added).toEqual({
			name: 'shop.example.com',
			verified: false,
			verification: [
				{
					type: 'TXT',
					domain: '_vercel.example.com',
					value: 'vc-domain-verify=shop.example.com,4f2a',
					reason: 'pending_domain_verification'
				}
			]
		});
		const [posted] = api.requests;
		expect(posted).toMatchObject({ method: 'POST', path: '/v10/projects/prj_1/domains' });
		expect(posted.query.get('slug')).toBe('garden-team');
		expect(posted.json).toEqual({ name: 'shop.example.com' });
	});

	it("says Vercel's answer when it refuses to add the domain", async () => {
		await serve(() => REFUSED);

		const adding = new VercelApiService().addProjectDomain('prj_1', 'shop.example.com', TOKEN);

		await expect(adding).rejects.toThrow('Status 403');
	});
});
