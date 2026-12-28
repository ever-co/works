import type { AgentExportEnvelope, AgentPermissions, AgentScope } from '@/lib/api/agents';

/**
 * An Agent as a file (`docs/specs/features/agents/spec.md` §5.11): what the browser reads
 * out of it before anything is sent. The API checks the file again on import.
 */

/** Five instruction files of 64 KB at most, and room for the rest of the file. */
export const AGENT_FILE_MAX_BYTES = 512 * 1024;

const FILE_VERSION = 1;
const SCOPES: readonly AgentScope[] = ['tenant', 'mission', 'idea', 'work'];

export type AgentFileProblem = 'notAnAgent' | 'newerVersion' | 'tooLarge';

export interface AgentFilePreview {
    name: string;
    title: string | null;
    /** How many of the instruction files have a text. */
    instructionFiles: number;
    /** What the Agent was allowed to do. An imported Agent starts without any of it. */
    permissions: Array<keyof AgentPermissions>;
}

export type AgentFileReading =
    | { ok: true; envelope: AgentExportEnvelope; preview: AgentFilePreview }
    | { ok: false; problem: AgentFileProblem };

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFilledText(value: unknown): value is string {
    return typeof value === 'string' && value.trim() !== '';
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function isAgentEnvelope(value: JsonObject): boolean {
    const { identity, model, runtime, avatar, files } = value;
    if (!isObject(identity) || !isFilledText(identity.name)) return false;
    if (!SCOPES.some((scope) => scope === identity.scope)) return false;
    return [model, runtime, avatar, files].every(isObject);
}

/**
 * The same Agent without what belongs to the workspace it came from. A file that was made
 * over the API can name the Works it was assigned to, and an import into another
 * organization would be refused because of them.
 */
function withoutSourceWorkspace(envelope: AgentExportEnvelope): AgentExportEnvelope {
    const { targets: _targets, ...runtime } = envelope.runtime;
    const hasPicture = envelope.avatar.mode === 'image';
    const mode = hasPicture ? 'initials' : envelope.avatar.mode;
    const avatar = { ...envelope.avatar, mode, imageUploadId: null };
    return { ...envelope, meta: { exportedAt: envelope.meta?.exportedAt ?? '' }, runtime, avatar };
}

function previewOf(envelope: AgentExportEnvelope): AgentFilePreview {
    const texts = Object.values(envelope.files).filter(isFilledText);
    const permissions = Object.entries(envelope.runtime.permissions ?? {})
        .filter(([, isAllowed]) => isAllowed === true)
        .map(([name]) => name as keyof AgentPermissions);
    const title = isFilledText(envelope.identity.title) ? envelope.identity.title : null;
    return { name: envelope.identity.name, title, instructionFiles: texts.length, permissions };
}

export function readAgentFile(text: string): AgentFileReading {
    const value = parseJson(text);
    if (!isObject(value)) return { ok: false, problem: 'notAnAgent' };
    const isNewer = typeof value.version === 'number' && value.version > FILE_VERSION;
    if (isNewer && isObject(value.identity)) return { ok: false, problem: 'newerVersion' };
    const isReadable = value.version === FILE_VERSION && isAgentEnvelope(value);
    if (!isReadable) return { ok: false, problem: 'notAnAgent' };
    const envelope = withoutSourceWorkspace(value as unknown as AgentExportEnvelope);
    return { ok: true, envelope, preview: previewOf(envelope) };
}

export function agentFileName(slug: string): string {
    return `${slug || 'agent'}.agent.json`;
}
