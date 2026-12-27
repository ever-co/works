/**
 * The connector through the installed `pipedrive` SDK, against a local HTTP server that answers like
 * the Pipedrive API. `pipedrive-connector-plugin.spec.ts` replaces the SDK with a double, so only this
 * suite sees an SDK update that changes a request or the answer the connector reads. The SDK sends
 * through axios to a fixed address, so the only changes made here are the base path its
 * configurations are built with and a proxy on a closed local port for https, the scheme only the
 * real API uses; everything else is the installed SDK.
 */
import { startLocalApi, type LocalApi, type LocalApiReply, type LocalApiRequest } from '@ever-works/plugin/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PIPEDRIVE_PULL_PAGE_SIZE, PipedriveConnectorPlugin } from './pipedrive-connector-plugin.js';

const localPipedrive = vi.hoisted(() => ({ url: '' }));

vi.mock('pipedrive/v1', async (importOriginal) => {
	const installed = await importOriginal<typeof import('pipedrive/v1')>();
	class LocalConfiguration extends installed.Configuration {
		constructor(parameters: ConstructorParameters<typeof installed.Configuration>[0] = {}) {
			super({ ...parameters, basePath: `${localPipedrive.url}/v1` });
		}
	}
	return { ...installed, Configuration: LocalConfiguration };
});

vi.mock('pipedrive/v2', async (importOriginal) => {
	const installed = await importOriginal<typeof import('pipedrive/v2')>();
	class LocalConfiguration extends installed.Configuration {
		constructor(parameters: ConstructorParameters<typeof installed.Configuration>[0] = {}) {
			super({ ...parameters, basePath: `${localPipedrive.url}/api/v2` });
		}
	}
	return { ...installed, Configuration: LocalConfiguration };
});

const SETTINGS = { apiToken: 'pd-test-token' };
const SINCE = '2030-07-20T00:00:00.000Z';

describe('PipedriveConnectorPlugin through the installed Pipedrive SDK', () => {
	let api: LocalApi;

	beforeAll(async () => {
		const closed = await startLocalApi(() => ({}));
		await closed.close();
		vi.stubEnv('https_proxy', closed.url);
		vi.stubEnv('http_proxy', '');
		vi.stubEnv('all_proxy', '');
		vi.stubEnv('no_proxy', '');
	});

	afterAll(() => {
		vi.unstubAllEnvs();
	});

	afterEach(async () => {
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		localPipedrive.url = api.url;
	}

	it('reads the user and company the token belongs to', async () => {
		await serve(() => ({
			body: {
				success: true,
				data: { id: 42, name: 'Rosa Field', company_name: 'Garden Supplies', company_domain: 'gardensupplies' }
			}
		}));

		const result = await new PipedriveConnectorPlugin().verifyConnection({}, { settings: SETTINGS });

		expect(result).toEqual({
			valid: true,
			details: {
				userId: '42',
				userName: 'Rosa Field',
				companyName: 'Garden Supplies',
				companyDomain: 'gardensupplies'
			}
		});
		const [request] = api.requests;
		expect(request).toMatchObject({ method: 'GET', path: '/v1/users/me' });
		expect(request.headers['x-api-token']).toBe('pd-test-token');
	});

	it('adds a note to the deal the target names', async () => {
		await serve(() => ({ body: { success: true, data: { id: 301, content: 'Order confirmed.', deal_id: 17 } } }));

		const result = await new PipedriveConnectorPlugin().send(
			{
				text: 'Order confirmed.',
				messageRef: 'ref-1',
				attribution: { userId: 'user-1' },
				target: { dealId: '17' }
			},
			{ connectorId: 'connector-1', settings: SETTINGS }
		);

		expect(result.providerMessageId).toBe('301');
		expect(api.requests[0]).toMatchObject({
			method: 'POST',
			path: '/v1/notes',
			json: { content: 'Order confirmed.', deal_id: 17 }
		});
	});

	it('creates a person through the v2 API', async () => {
		await serve(() => ({ body: { success: true, data: { id: 88, name: 'Tomas Reed' } } }));

		const result = await new PipedriveConnectorPlugin().createRecord(
			{ collection: 'persons', idempotencyKey: 'person-1', fields: { name: 'Tomas Reed' } },
			{ connectorId: 'connector-1', settings: SETTINGS }
		);

		expect(result).toEqual({ provider: 'pipedrive-connector', recordId: '88' });
		expect(api.requests[0]).toMatchObject({
			method: 'POST',
			path: '/api/v2/persons',
			json: { name: 'Tomas Reed' }
		});
	});

	it('pulls recent deals since the window and keeps the next page', async () => {
		await serve(() => ({
			body: {
				success: true,
				data: [
					{
						item: 'deal',
						id: 17,
						data: {
							id: 17,
							title: 'Spring seed order',
							status: 'open',
							value: 120,
							currency: 'EUR',
							add_time: '2030-07-21 09:00:00',
							update_time: '2030-07-22 10:00:00'
						}
					}
				],
				additional_data: {
					pagination: {
						start: 0,
						limit: PIPEDRIVE_PULL_PAGE_SIZE,
						more_items_in_collection: true,
						next_start: 50
					}
				}
			}
		}));

		const result = await new PipedriveConnectorPlugin().pullEvents({ since: SINCE, settings: SETTINGS });

		expect(result.events).toHaveLength(1);
		expect(result.events[0]).toMatchObject({
			kind: 'pipedrive.deal',
			occurredAt: '2030-07-22T10:00:00.000Z',
			subject: { type: 'crm-record', externalId: '17', title: 'Spring seed order' },
			payload: { changeType: 'created', fields: { title: 'Spring seed order', value: 120, currency: 'EUR' } }
		});
		expect(JSON.parse(result.nextCursor as string)).toMatchObject({ t: 'deals', n: 50 });
		const [request] = api.requests;
		expect(request.path).toBe('/v1/recents');
		expect(Object.fromEntries(request.query)).toMatchObject({
			since_timestamp: '2030-07-20 00:00:00',
			items: 'deal',
			limit: String(PIPEDRIVE_PULL_PAGE_SIZE)
		});
	});

	it('says why Pipedrive refused the pull when the token was revoked', async () => {
		await serve(() => ({ status: 401, body: { success: false, error: 'unauthorized access', errorCode: 401 } }));

		const pulling = new PipedriveConnectorPlugin().pullEvents({ since: SINCE, settings: SETTINGS });

		await expect(pulling).rejects.toThrow('Pipedrive getRecents failed: unauthorized access');
	});
});
