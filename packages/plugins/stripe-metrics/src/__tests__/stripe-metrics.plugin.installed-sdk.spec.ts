/**
 * The plugin through the installed `stripe` SDK, against a local HTTP server that answers like the
 * Stripe API. `stripe-metrics.plugin.spec.ts` replaces the SDK with a double, so only this suite sees
 * an SDK update that changes the request, the paging or the answer. The SDK sends through
 * `node:http` to a fixed host, so the only change made here is the host, port and protocol it is
 * built with; everything else is the installed SDK.
 */
import { startLocalApi, type LocalApi, type LocalApiReply } from '@ever-works/plugin/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	STRIPE_METRIC_IDS,
	StripeMetricsPlugin,
	clearStripeClientCache,
	resolveWindowRange
} from '../stripe-metrics.plugin.js';

const localStripe = vi.hoisted(() => ({ port: 0 }));

vi.mock('stripe', async (importOriginal) => {
	const installed = await importOriginal<typeof import('stripe')>();
	class LocalStripe extends installed.default {
		constructor(key: string, config: ConstructorParameters<typeof installed.default>[1] = {}) {
			super(key, { ...config, host: '127.0.0.1', port: localStripe.port, protocol: 'http' });
		}
	}
	return { ...installed, default: LocalStripe };
});

const SETTINGS = { secretKey: 'sk_test_garden' };
const ANCHOR = '2030-01-02T15:30:00Z';

function charge(id: string, amount: number, currency: string, paid: boolean): Record<string, unknown> {
	return { id, object: 'charge', amount, currency, paid };
}

describe('StripeMetricsPlugin through the installed Stripe SDK', () => {
	let api: LocalApi;

	beforeEach(() => {
		clearStripeClientCache();
	});

	afterEach(async () => {
		clearStripeClientCache();
		await api.close();
	});

	async function serve(answer: (startingAfter: string | null) => LocalApiReply): Promise<void> {
		api = await startLocalApi((request) => answer(request.query.get('starting_after')));
		localStripe.port = Number(new URL(api.url).port);
	}

	it('reads the available balance in the configured currency', async () => {
		await serve(() => ({
			body: {
				object: 'balance',
				available: [
					{ amount: 900, currency: 'eur' },
					{ amount: 12345, currency: 'usd' }
				],
				pending: []
			}
		}));

		const sample = await new StripeMetricsPlugin().getMetricValue(
			{ metricId: STRIPE_METRIC_IDS.BALANCE_AVAILABLE, window: 'point' },
			SETTINGS
		);

		expect(sample).toMatchObject({ value: 123.45, unit: 'usd' });
		const [request] = api.requests;
		expect(request.method).toBe('GET');
		expect(request.path).toBe('/v1/balance');
		expect(request.headers.authorization).toBe('Bearer sk_test_garden');
	});

	it('sums the paid charges of the window across every page Stripe returns', async () => {
		await serve((startingAfter) => {
			if (startingAfter === 'ch_2') {
				return {
					body: {
						object: 'list',
						url: '/v1/charges',
						has_more: false,
						data: [charge('ch_3', 700, 'usd', true)]
					}
				};
			}
			return {
				body: {
					object: 'list',
					url: '/v1/charges',
					has_more: true,
					data: [charge('ch_1', 2500, 'usd', true), charge('ch_2', 4000, 'usd', false)]
				}
			};
		});

		const sample = await new StripeMetricsPlugin().getMetricValue(
			{ metricId: STRIPE_METRIC_IDS.GROSS_VOLUME, window: 'day', windowAnchor: ANCHOR },
			SETTINGS
		);

		expect(sample).toMatchObject({ value: 32, unit: 'usd' });
		const { gte, lt } = resolveWindowRange('day', ANCHOR);
		const [first, second] = api.requests;
		expect(api.requests).toHaveLength(2);
		expect(first.path).toBe('/v1/charges');
		expect(first.query.get('created[gte]')).toBe(String(gte));
		expect(first.query.get('created[lt]')).toBe(String(lt));
		expect(first.query.get('limit')).toBe('100');
		expect(second.query.get('starting_after')).toBe('ch_2');
	});

	it('reports the reason Stripe gives when it refuses the key', async () => {
		await serve(() => ({
			status: 401,
			body: { error: { type: 'invalid_request_error', message: 'Invalid API Key provided: sk_test_****rden' } }
		}));

		const result = await new StripeMetricsPlugin().validateConnection(SETTINGS);

		expect(result).toEqual({
			success: false,
			message: 'Stripe connection failed: Invalid API Key provided: sk_test_****rden'
		});
		expect(api.requests).toHaveLength(1);
	});
});
