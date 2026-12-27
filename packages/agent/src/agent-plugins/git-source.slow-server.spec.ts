import { mkdtemp } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HttpClient } from 'isomorphic-git';
import type { AgentPluginAllowlistService } from './allowlist.service';
import { AgentPluginGitSource } from './git-source';

const clone = jest.fn();
jest.mock('isomorphic-git', () => ({
    clone: (options: unknown) => clone(options),
    resolveRef: async () => 'a'.repeat(40),
}));

/** Without a limit of our own Node gives up after five seconds. */
const SERVER_DELAY_MS = 6_500;
const TEST_TIMEOUT_MS = 30_000;

describe('AgentPluginGitSource with a slow Git server', () => {
    let server: Server;
    let address: string;

    beforeAll(async () => {
        server = createServer((_request, response) => {
            setTimeout(() => response.end('ok'), SERVER_DELAY_MS);
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    });

    afterAll(() => {
        server.closeAllConnections();
        server.close();
    });

    it(
        'waits for the answer',
        async () => {
            // Only https addresses are accepted, so the test server is asked through the client the clone gets.
            clone.mockImplementation(({ http }: { http: HttpClient }) =>
                http.request({ url: address, method: 'GET', headers: {} }),
            );
            const allowlist = { check: async () => ({ allowed: true }) };
            const source = new AgentPluginGitSource(
                allowlist as unknown as AgentPluginAllowlistService,
            );
            const folder = await mkdtemp(join(tmpdir(), 'ap-git-'));

            const plugin = await source.acquire({
                url: 'https://example.com/plugin.git',
                destDir: join(folder, 'plugin'),
            });

            expect(plugin.resolvedSha).toHaveLength(40);
            expect(clone).toHaveBeenCalledTimes(1);
        },
        TEST_TIMEOUT_MS,
    );
});
