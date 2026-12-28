const MCP_PATH = '/mcp';

/**
 * The address a person gives their assistant to reach this installation's MCP
 * server, from `PUBLIC_MCP_URL` (`https://mcp.example.com`, with or without the
 * `/mcp` path). `null` when the setting is missing or is no web address: there
 * is no default on purpose, a self-hosted installation must never send its
 * people, and their keys, to somebody else's server.
 */
export function publicMcpEndpoint(): string | null {
    const configured = process.env.PUBLIC_MCP_URL?.trim();
    if (!configured) return null;
    const url = parseWebAddress(configured);
    if (!url) return null;
    const path = url.pathname.replace(/\/+$/, '');
    if (path.endsWith(MCP_PATH)) return `${url.origin}${path}`;
    return `${url.origin}${path}${MCP_PATH}`;
}

function parseWebAddress(value: string): URL | null {
    try {
        const url = new URL(value);
        const isWebAddress = url.protocol === 'https:' || url.protocol === 'http:';
        return isWebAddress ? url : null;
    } catch {
        return null;
    }
}
