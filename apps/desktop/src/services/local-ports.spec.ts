import * as net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
	DEFAULT_LOCAL_PORTS,
	allowedOriginsValue,
	apiHealthUrl,
	configuredLocalPorts,
	ephemeralLoopbackPort,
	localOrigins,
	localStackEnvEntries,
	pickLocalPorts,
	probeLoopbackPort,
	serviceListenEnv,
	webAppUrl
} from './local-ports';

describe('configuredLocalPorts', () => {
	it('reads the API port from PORT and the web port from WEB_URL', () => {
		expect(configuredLocalPorts({ PORT: '3105', WEB_URL: 'http://localhost:3004' })).toEqual({
			web: 3004,
			api: 3105
		});
		// Any loopback spelling of the web's URL counts.
		expect(configuredLocalPorts({ PORT: '3100', WEB_URL: 'http://127.0.0.1:3000' })).toEqual({
			web: 3000,
			api: 3100
		});
		// The IPv6 loopback spelling counts too (`URL.hostname` keeps its brackets).
		expect(configuredLocalPorts({ WEB_URL: 'http://[::1]:3005' }).web).toBe(3005);
	});

	it('falls back to the defaults for anything missing or unusable', () => {
		expect(configuredLocalPorts({})).toEqual(DEFAULT_LOCAL_PORTS);
		expect(configuredLocalPorts({ PORT: 'abc', WEB_URL: 'not a url' })).toEqual(DEFAULT_LOCAL_PORTS);
		expect(configuredLocalPorts({ PORT: '70000', WEB_URL: 'http://127.0.0.1' })).toEqual(DEFAULT_LOCAL_PORTS);
		// A non-loopback WEB_URL says nothing about the port the local web server listens on.
		expect(configuredLocalPorts({ WEB_URL: 'https://app.example.com:8443' }).web).toBe(3000);
	});
});

describe('the URLs every consumer gets', () => {
	const ports = { web: 3001, api: 3101 };

	it('builds loopback URLs for the window, the health check and the navigation allow-list', () => {
		// The web on `localhost` (Next.js loops on a 127.0.0.1 hostname), the API on 127.0.0.1.
		expect(webAppUrl(ports)).toBe('http://localhost:3001');
		expect(apiHealthUrl(ports)).toBe('http://127.0.0.1:3101/api/health');
		expect(localOrigins(ports)).toEqual(['http://localhost:3001', 'http://127.0.0.1:3101']);
	});

	it('writes the same ports into the keys the API and the web read', () => {
		expect(localStackEnvEntries(ports)).toEqual({
			PORT: '3101',
			API_URL: 'http://127.0.0.1:3101',
			NEXT_PUBLIC_API_URL: 'http://127.0.0.1:3101',
			WEB_URL: 'http://localhost:3001',
			NEXT_PUBLIC_WEB_URL: 'http://localhost:3001',
			ALLOWED_ORIGINS: 'http://localhost:3001,http://127.0.0.1:3001,http://[::1]:3001'
		});
	});

	it('replaces stale loopback CORS origins and keeps the operator own ones', () => {
		expect(
			allowedOriginsValue(ports, ' http://localhost:3000, https://tunnel.example.com ,http://127.0.0.1:3000,')
		).toBe('http://localhost:3001,http://127.0.0.1:3001,http://[::1]:3001,https://tunnel.example.com');
	});

	it('gives each service its own listen port on the loopback address', () => {
		expect(serviceListenEnv('api', ports)).toEqual({ PORT: '3101', API_HOST: '127.0.0.1' });
		expect(serviceListenEnv('web', ports)).toEqual({ PORT: '3001', HOSTNAME: 'localhost' });
	});
});

describe('pickLocalPorts', () => {
	const probeFree = (busy: number[]) => async (port: number) => !busy.includes(port);

	it('keeps free configured ports', async () => {
		await expect(pickLocalPorts({ web: 3000, api: 3100 }, { probe: probeFree([]) })).resolves.toEqual({
			ports: { web: 3000, api: 3100 },
			moved: []
		});
	});

	it('moves a busy port to the next free one and reports it', async () => {
		await expect(pickLocalPorts({ web: 3000, api: 3100 }, { probe: probeFree([3000, 3001]) })).resolves.toEqual({
			ports: { web: 3002, api: 3100 },
			moved: [{ service: 'web', from: 3000, to: 3002 }]
		});
	});

	it('never gives the API the port the web took', async () => {
		const picked = await pickLocalPorts({ web: 3000, api: 3000 }, { probe: probeFree([]) });
		expect(picked.ports).toEqual({ web: 3000, api: 3001 });
		expect(picked.moved).toEqual([{ service: 'api', from: 3000, to: 3001 }]);
	});

	it('asks the OS for a port when none near the configured one is free', async () => {
		const busy = Array.from({ length: 21 }, (_, offset) => 3000 + offset);
		const picked = await pickLocalPorts(
			{ web: 3000, api: 3100 },
			{ probe: probeFree(busy), ephemeralPort: async () => 49_152 }
		);
		expect(picked.ports.web).toBe(49_152);
	});

	it('fails loudly when no port can be found', async () => {
		await expect(pickLocalPorts({ web: 3000, api: 3100 }, { probe: async () => false, span: 2 })).rejects.toThrow(
			/no free port/
		);
	});
});

describe('probeLoopbackPort (real sockets)', () => {
	const servers: net.Server[] = [];

	afterEach(async () => {
		await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
	});

	function listen(host: string, port = 0): Promise<number> {
		return new Promise((resolve, reject) => {
			const server = net.createServer();
			servers.push(server);
			server.once('error', reject);
			server.listen({ host, port }, () => resolve((server.address() as net.AddressInfo).port));
		});
	}

	it('reports a free port as free', async () => {
		const port = await ephemeralLoopbackPort();
		await expect(probeLoopbackPort(port)).resolves.toBe(true);
	});

	it('reports a port held on the loopback address as busy', async () => {
		const port = await listen('127.0.0.1');
		await expect(probeLoopbackPort(port)).resolves.toBe(false);
	});

	it('reports a port held on every interface as busy (a developer dev server)', async () => {
		// On Windows a second 0.0.0.0 or 127.0.0.1 bind next to this one succeeds: only the connect and the
		// dual-stack probes see it.
		const port = await listen('0.0.0.0');
		await expect(probeLoopbackPort(port)).resolves.toBe(false);
	});
});
