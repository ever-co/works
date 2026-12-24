/**
 * The plugin through the installed `@google-analytics/data` client and its gRPC transport, against a
 * local gRPC server built from the client's own proto files. `google-analytics-metrics.plugin.spec.ts`
 * replaces the client with a double, so only this suite sees a client update that changes the request,
 * the decoded report or the status codes. The client is pointed at the local server with plain-text
 * channel credentials, so signing in to Google is the one step it skips.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { refuseOutsideHosts } from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	GA_METRIC_IDS,
	GoogleAnalyticsMetricsPlugin,
	resolveWindowDateRange
} from '../google-analytics-metrics.plugin.js';

interface GrpcStatus {
	code: number;
	details: string;
}

interface LocalAnswer {
	report?: Record<string, unknown>;
	status?: GrpcStatus;
}

type GrpcCallback = (error: GrpcStatus | null, response?: Record<string, unknown>) => void;

interface GrpcServer {
	addService(service: unknown, handlers: Record<string, unknown>): void;
	bindAsync(address: string, credentials: unknown, done: (error: Error | null, port: number) => void): void;
	forceShutdown(): void;
}

interface LoadedProtos {
	google: { analytics: { data: { v1beta: { BetaAnalyticsData: { service: unknown } } } } };
}

interface GrpcModule {
	Server: new () => GrpcServer;
	ServerCredentials: { createInsecure(): unknown };
	credentials: { createInsecure(): unknown };
	loadPackageDefinition(definition: unknown): LoadedProtos;
	status: { UNAUTHENTICATED: number; PERMISSION_DENIED: number };
}

interface ProtoLoader {
	loadSync(file: string, options: Record<string, unknown>): unknown;
}

const local = vi.hoisted(() => ({
	port: 0,
	channel: undefined as unknown,
	clients: [] as Array<{ close(): Promise<void> }>
}));

vi.mock('@google-analytics/data', async (importOriginal) => {
	const installed = await importOriginal<typeof import('@google-analytics/data')>();
	type ClientOptions = NonNullable<ConstructorParameters<typeof installed.BetaAnalyticsDataClient>[0]>;
	class LocalBetaAnalyticsDataClient extends installed.BetaAnalyticsDataClient {
		constructor(options: ClientOptions = {}) {
			const sslCreds = local.channel as ClientOptions['sslCreds'];
			super({ ...options, apiEndpoint: '127.0.0.1', port: local.port, sslCreds });
			local.clients.push(this);
		}
	}
	return { ...installed, BetaAnalyticsDataClient: LocalBetaAnalyticsDataClient };
});

const requireHere = createRequire(import.meta.url);
const clientEntry = requireHere.resolve('@google-analytics/data');
const requireFromClient = createRequire(clientEntry);
const transportEntry = requireFromClient.resolve('google-gax');
const grpc = (requireFromClient('google-gax') as { grpc: GrpcModule }).grpc;
const protoLoader = createRequire(transportEntry)('@grpc/proto-loader') as ProtoLoader;

const CLIENT_PROTOS = join(dirname(clientEntry), '..', 'protos');
const TRANSPORT_PROTOS = join(dirname(transportEntry), '..', 'protos');

const SETTINGS = {
	propertyId: '123456789',
	serviceAccountJson: JSON.stringify({
		type: 'service_account',
		project_id: 'garden-club-reports',
		client_email: 'reports@garden-club-reports.example.com',
		private_key: '-----BEGIN PRIVATE KEY-----\nlocal\n-----END PRIVATE KEY-----\n'
	})
};

const ANCHOR = '2026-07-19T15:30:00Z';

function analyticsDataService(): unknown {
	const definition = protoLoader.loadSync('google/analytics/data/v1beta/analytics_data_api.proto', {
		includeDirs: [CLIENT_PROTOS, TRANSPORT_PROTOS],
		longs: String,
		enums: String,
		oneofs: true
	});
	return grpc.loadPackageDefinition(definition).google.analytics.data.v1beta.BetaAnalyticsData.service;
}

describe('GoogleAnalyticsMetricsPlugin through the installed Google Analytics client', () => {
	let server: GrpcServer;
	let requests: Array<Record<string, unknown>>;
	let outside: ReturnType<typeof refuseOutsideHosts>;

	afterEach(async () => {
		await Promise.all(local.clients.splice(0).map((client) => client.close()));
		server.forceShutdown();
		outside.restore();
	});

	async function serve(answer: LocalAnswer): Promise<void> {
		requests = [];
		server = new grpc.Server();
		server.addService(analyticsDataService(), {
			runReport: (call: { request: Record<string, unknown> }, callback: GrpcCallback) => {
				requests.push(call.request);
				if (answer.status) {
					callback(answer.status);
					return;
				}
				callback(null, answer.report);
			}
		});
		local.port = await new Promise<number>((resolve, reject) => {
			server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, port) => {
				if (error) {
					reject(error);
					return;
				}
				resolve(port);
			});
		});
		local.channel = grpc.credentials.createInsecure();
		outside = refuseOutsideHosts();
	}

	it('asks for the metric over the window and reads the value of the report', async () => {
		await serve({ report: { rows: [{ metricValues: [{ value: '42' }] }], rowCount: 1 } });

		const sample = await new GoogleAnalyticsMetricsPlugin().getMetricValue(
			{ metricId: GA_METRIC_IDS.ACTIVE_USERS, window: 'week', windowAnchor: ANCHOR },
			SETTINGS
		);

		expect(sample).toMatchObject({ value: 42, unit: 'count' });
		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({
			property: 'properties/123456789',
			dateRanges: [resolveWindowDateRange('week', ANCHOR)],
			metrics: [{ name: 'activeUsers' }]
		});
		expect(outside.refused).toEqual([]);
	});

	it('reads a report without rows as zero', async () => {
		await serve({ report: { rowCount: 0 } });

		const sample = await new GoogleAnalyticsMetricsPlugin().getMetricValue(
			{ metricId: GA_METRIC_IDS.CONVERSIONS, window: 'day', windowAnchor: ANCHOR },
			SETTINGS
		);

		expect(sample.value).toBe(0);
		expect(requests[0]).toMatchObject({ metrics: [{ name: 'keyEvents' }] });
	});

	it('reports refused credentials as an auth error, without retrying', async () => {
		await serve({
			status: { code: grpc.status.UNAUTHENTICATED, details: 'Request had invalid authentication credentials.' }
		});

		const reading = new GoogleAnalyticsMetricsPlugin().getMetricValue(
			{ metricId: GA_METRIC_IDS.SESSIONS, window: 'month', windowAnchor: ANCHOR },
			SETTINGS
		);

		await expect(reading).rejects.toMatchObject({ code: 'auth_error', status: 401 });
		expect(requests).toHaveLength(1);
	});

	it('says the connection check failed when the account cannot read the property', async () => {
		await serve({
			status: { code: grpc.status.PERMISSION_DENIED, details: 'User does not have sufficient permissions.' }
		});

		const result = await new GoogleAnalyticsMetricsPlugin().validateConnection(SETTINGS);

		expect(result.success).toBe(false);
		expect(result.message).toContain('User does not have sufficient permissions.');
		expect(requests).toHaveLength(1);
	});
});
