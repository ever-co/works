/**
 * Where the API's HTTP server listens.
 *
 * - `PORT`: the port (default 3100).
 * - `API_HOST`: the address to bind. Unset or blank keeps the default, every
 *   interface, which a container or a cluster needs. The desktop app sets it
 *   to `127.0.0.1` so the API it runs on a user's machine is not reachable
 *   from the LAN. A dedicated name, not `HOST`: some shells (tcsh) export
 *   `HOST` as the machine's name, and binding that would change where an
 *   unrelated install listens.
 */

export const DEFAULT_API_PORT = 3100;

export interface ListenAddress {
    port: number | string;
    /** Absent: every interface (Node's default). */
    host?: string;
}

export function resolveListenAddress(
    env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): ListenAddress {
    const port = env.PORT ?? DEFAULT_API_PORT;
    const host = env.API_HOST?.trim();
    return host ? { port, host } : { port };
}
