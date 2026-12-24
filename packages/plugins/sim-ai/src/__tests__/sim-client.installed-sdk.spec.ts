/**
 * The client through the installed `simstudio-ts-sdk`, against a local HTTP server that answers
 * like Sim: one with only the routes from before the v2 API, one with only v2, and one with both.
 * `sim-client.spec.ts` replaces the SDK with a double, so only this suite sees what it sends.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import type { SimAiSettings, SimWorkflowInput } from '../types.js';
import { SimClientWrapper } from '../utils/sim-client.js';

type Routes = Record<string, () => LocalApiReply>;

const WORKFLOW_ID = 'wf-1';
const STATUS = `GET /api/workflows/${WORKFLOW_ID}/status`;
const OLDER_RUN = `POST /api/workflows/${WORKFLOW_ID}/execute`;
const V2_RUN = `POST /api/v2/workflows/${WORKFLOW_ID}/execute`;
const V2_DEPLOYMENT = `GET /api/v2/workflows/${WORKFLOW_ID}/deployment`;

const OUTPUT = { items: [{ name: 'Seed tray', url: 'https://garden.example.com/trays' }] };
const INPUT: SimWorkflowInput = {
	metadata: { workId: 'work-1', workName: 'Garden Tools', workSlug: 'garden-tools', targetItems: 5 }
};
const SETTINGS: SimAiSettings = { apiKey: 'test-key', baseUrl: '', timeoutMs: 5000 };

const deployed = (): LocalApiReply => ({ body: { isDeployed: true, needsRedeployment: false } });
const olderRunDone = (): LocalApiReply => ({ body: { success: true, output: OUTPUT } });
const v2RunDone = (): LocalApiReply => ({
	body: {
		data: {
			runId: 'run-1',
			workflowId: WORKFLOW_ID,
			status: 'completed',
			output: OUTPUT,
			blockOutputs: null,
			error: null,
			durationMs: 12
		}
	}
});
const v2Deployed = (): LocalApiReply => ({
	body: { data: { id: WORKFLOW_ID, isDeployed: true, needsRedeployment: false } }
});

const OLDER_SERVER: Routes = { [STATUS]: deployed, [OLDER_RUN]: olderRunDone };
const V2_SERVER: Routes = { [V2_RUN]: v2RunDone, [V2_DEPLOYMENT]: v2Deployed };
const BOTH_SERVER: Routes = { ...OLDER_SERVER, ...V2_SERVER };

/** What a web server answers for a path it has no route for: no JSON, no Sim error code. */
const NO_SUCH_ROUTE: LocalApiReply = {
	status: 404,
	body: '<!DOCTYPE html><title>404: This page could not be found.</title>',
	headers: { 'content-type': 'text/html' }
};

function routeOf(request: LocalApiRequest): string {
	return `${request.method} ${request.path}`;
}

function answerFrom(routes: Routes, request: LocalApiRequest): LocalApiReply {
	const answer = routes[routeOf(request)];
	if (!answer) {
		return NO_SUCH_ROUTE;
	}
	return answer();
}

describe('SimClientWrapper through the installed Sim SDK', () => {
	let api: LocalApi | undefined;
	let outsideHosts: ReturnType<typeof refuseOutsideHosts> | undefined;
	const logger = { log: vi.fn(), warn: vi.fn() };

	afterEach(async () => {
		vi.restoreAllMocks();
		outsideHosts?.restore();
		outsideHosts = undefined;
		await api?.close();
		api = undefined;
	});

	async function clientFor(routes: Routes): Promise<SimClientWrapper> {
		api = await startLocalApi((request) => answerFrom(routes, request));
		outsideHosts = refuseOutsideHosts();
		return new SimClientWrapper({ apiKey: 'test-key', baseUrl: `${api.url}/`, logger });
	}

	function requestsSeen(): LocalApiRequest[] {
		return api?.requests ?? [];
	}

	function routesSeen(): string[] {
		return requestsSeen().map(routeOf);
	}

	function refusedHosts(): string[] {
		return outsideHosts?.refused ?? [];
	}

	describe('runs', () => {
		it.each([
			['only the v2 API', V2_SERVER],
			['both APIs', BOTH_SERVER]
		])('sends the run to the v2 API on a server with %s', async (_kind, routes) => {
			const client = await clientFor(routes);

			const result = await client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS);

			expect(result.output).toEqual(OUTPUT);
			expect(routesSeen()).toEqual([V2_RUN]);
			expect(requestsSeen()[0]).toMatchObject({ headers: { 'x-api-key': 'test-key' }, json: { input: INPUT } });
			expect(refusedHosts()).toEqual([]);
		});

		it('sends the same input once to the older route on a server from before the v2 API', async () => {
			const client = await clientFor(OLDER_SERVER);

			const result = await client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS);

			expect(result.output).toEqual(OUTPUT);
			expect(routesSeen()).toEqual([V2_RUN, OLDER_RUN]);
			expect(requestsSeen()[1]).toMatchObject({ headers: { 'x-api-key': 'test-key' } });
			expect(requestsSeen()[1].json).toEqual(INPUT);
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('older route'));
			expect(refusedHosts()).toEqual([]);
		});

		it('says the workflow was not found when the older route does not know it either', async () => {
			const client = await clientFor({
				[STATUS]: deployed,
				[OLDER_RUN]: () => ({ status: 404, body: { error: 'Workflow not found' } })
			});

			await expect(client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS)).rejects.toThrow(
				'Workflow "wf-1" was not found on this SIM server'
			);
			expect(routesSeen()).toEqual([V2_RUN, OLDER_RUN]);
		});

		it('does not try the older route when the v2 API says the workflow is missing', async () => {
			const client = await clientFor({
				...BOTH_SERVER,
				[V2_RUN]: () => ({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Workflow not found' } } })
			});

			await expect(client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS)).rejects.toThrow('Workflow not found');
			expect(routesSeen()).toEqual([V2_RUN]);
		});

		it('does not try the older route when the v2 API cannot be reached', async () => {
			const gone = await startLocalApi(() => ({}));
			await gone.close();
			outsideHosts = refuseOutsideHosts();
			const sent = vi.spyOn(globalThis, 'fetch');
			const client = new SimClientWrapper({ apiKey: 'test-key', baseUrl: `${gone.url}/`, logger });

			await expect(client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS)).rejects.toThrow();
			const urlsSent = sent.mock.calls.map(([input]) => String(input));
			expect(urlsSent).toEqual([`${gone.url}/api/v2/workflows/${WORKFLOW_ID}/execute`]);
		});

		it.each([
			[401, 'UNAUTHORIZED', 'Invalid API key', 'Invalid SIM API key'],
			[500, 'INTERNAL_ERROR', 'Database unavailable', 'SIM error: Database unavailable']
		])('sends a run the v2 API refuses with %i nowhere else', async (status, code, message, shown) => {
			const client = await clientFor({
				...BOTH_SERVER,
				[V2_RUN]: () => ({ status, body: { error: { code, message } } })
			});

			await expect(client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS)).rejects.toThrow(shown);
			expect(routesSeen()).toEqual([V2_RUN]);
			expect(refusedHosts()).toEqual([]);
		});

		it('does not carry the key along when the older route redirects to another host', async () => {
			const client = await clientFor({
				[STATUS]: deployed,
				[OLDER_RUN]: () => ({ status: 307, headers: { location: 'http://elsewhere.example.com/api/run' } })
			});

			await expect(client.executeWorkflow(WORKFLOW_ID, INPUT, SETTINGS)).rejects.toThrow('HTTP 307');
			expect(routesSeen()).toEqual([V2_RUN, OLDER_RUN]);
			expect(refusedHosts()).toEqual([]);
		});
	});

	describe('Test connection', () => {
		it.each([
			['the routes from before the v2 API', OLDER_SERVER],
			['only the v2 API', V2_SERVER],
			['both APIs', BOTH_SERVER]
		])('finds the deployed workflow on a server with %s without starting a run', async (_kind, routes) => {
			const client = await clientFor(routes);

			await expect(client.validateWorkflow(WORKFLOW_ID)).resolves.toBeUndefined();
			expect(routesSeen().filter((route) => route.startsWith('POST'))).toEqual([]);
			expect(refusedHosts()).toEqual([]);
		});

		it('reports a workflow the v2 API knows but has not deployed', async () => {
			const client = await clientFor({
				...V2_SERVER,
				[V2_DEPLOYMENT]: () => ({
					body: { data: { id: WORKFLOW_ID, isDeployed: false, needsRedeployment: false } }
				})
			});

			await expect(client.validateWorkflow(WORKFLOW_ID)).rejects.toThrow('is not deployed');
		});

		it('reports a refused key without asking the v2 API', async () => {
			const client = await clientFor({ [STATUS]: () => ({ status: 401, body: { error: 'Unauthorized' } }) });

			await expect(client.validateWorkflow(WORKFLOW_ID)).rejects.toThrow('Unauthorized');
			expect(routesSeen()).not.toContain(V2_DEPLOYMENT);
			expect(refusedHosts()).toEqual([]);
		});
	});
});
