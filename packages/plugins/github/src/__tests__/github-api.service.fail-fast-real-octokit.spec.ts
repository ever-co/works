import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubApiService } from '../github-api.service.js';

/**
 * Against the REAL `octokit` client (no mock) and a local server. By default that client raises no
 * error at a request limit: it sleeps until the limit is over and asks again. A caller that passes
 * `failFast` is told at once.
 */
interface Refusal {
	status: number;
	headers: Record<string, string>;
	message: string;
}

const inAnHour = () => String(Math.floor(Date.now() / 1000) + 3600);
const requestLimit = (): Refusal => ({
	status: 403,
	headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': inAnHour() },
	message: 'API rate limit exceeded for user ID 1.'
});
const SECONDARY_LIMIT: Refusal = {
	status: 403,
	headers: { 'retry-after': '1' },
	message: 'You have exceeded a secondary rate limit.'
};
const OUTAGE: Refusal = { status: 502, headers: {}, message: 'Bad gateway' };
const SHA = 'a'.repeat(40);

describe('failFast on GitHub reads (real Octokit)', () => {
	const api = new GitHubApiService();
	let server: Server;
	let baseUrl = '';
	/** What the server answers next. When none is left it answers 200. */
	let refusals: Refusal[] = [];
	let answer: object = {};
	let requests: string[] = [];

	beforeAll(async () => {
		server = createServer((request, response) => {
			requests.push(`${request.method} ${request.url}`);
			const refusal = refusals.shift();
			response.writeHead(refusal?.status ?? 200, { 'content-type': 'application/json', ...refusal?.headers });
			response.end(JSON.stringify(refusal ? { message: refusal.message } : answer));
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	beforeEach(() => {
		refusals = [];
		answer = {};
		requests = [];
	});

	afterEach(() => vi.unstubAllEnvs());

	afterAll(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	const options = { failFast: true };
	/** What the branch clean-up recognises as a request limit (`prReadRateLimitedUntil`). */
	const limited = { status: 403, response: { headers: { 'x-ratelimit-remaining': '0' } } };
	const calls: [string, () => Promise<unknown>, object][] = [
		['getRepository', () => api.getRepository('acme', 'app', 'tok', baseUrl, options), { reason: 'rate_limited' }],
		[
			'getCommitShaForRef',
			() => api.getCommitShaForRef('acme', 'app', 'heads/main', 'tok', baseUrl, options),
			limited
		],
		[
			'isAncestorCommit',
			() => api.isAncestorCommit('acme', 'app', SHA, 'b'.repeat(40), 'tok', baseUrl, options),
			limited
		],
		['getPullRequest', () => api.getPullRequest('acme', 'app', 7, 'tok', baseUrl, options), limited],
		['deleteBranch', () => api.deleteBranch('acme', 'app', 'task/t-1', 'tok', baseUrl, options), limited]
	];

	it.each(calls)('%s says at once that the request limit is reached', async (_name, call, error) => {
		refusals = [requestLimit()];

		await expect(call()).rejects.toMatchObject(error);

		expect(requests).toHaveLength(1);
	});

	it.each([
		['a secondary limit', SECONDARY_LIMIT],
		['an outage', OUTAGE]
	])('does not ask again after %s', async (_name, refusal) => {
		refusals = [refusal];

		await expect(api.getRepository('acme', 'app', 'tok', baseUrl, options)).rejects.toMatchObject({
			status: refusal.status
		});

		expect(requests).toHaveLength(1);
	});

	it('leaves the pull request author unverified without asking for the membership', async () => {
		vi.stubEnv('COMMUNITY_PR_VERIFIED_ORGS', 'acme');
		const branch = { ref: 'main', sha: SHA };
		answer = { number: 7, state: 'open', user: { login: 'marie-example' }, head: branch, base: branch };

		const pullRequest = await api.getPullRequest('acme', 'app', 7, 'tok', baseUrl, options);

		expect(pullRequest?.author).toEqual({ username: 'marie-example' });
		expect(requests).toEqual(['GET /repos/acme/app/pulls/7']);
	});

	it('waits for the end of a limit and asks again when the caller does not pass it', async () => {
		refusals = [SECONDARY_LIMIT];
		answer = {
			id: 1,
			name: 'app',
			full_name: 'acme/app',
			default_branch: 'main',
			owner: { login: 'acme' },
			size: 1
		};

		const repository = await api.getRepository('acme', 'app', 'tok', baseUrl);

		expect(repository?.defaultBranch).toBe('main');
		expect(requests).toHaveLength(2);
	}, 30_000);
});
