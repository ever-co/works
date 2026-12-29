import { createHash } from 'crypto';
import {
    BadRequestException,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    ServiceUnavailableException,
} from '@nestjs/common';
import { Agent, AgentScope } from '../entities/agent.entity';
import { AgentRepository } from '../database/repositories/agent.repository';
import type { ContextFileTarget } from '../database/repositories/context-file-revision.repository';
import type { ContextFileAuthorKind } from '../entities/context-file-revision.entity';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { agentSummaryLine } from '../activity-log/agent-activity-summary';
import { isUuid } from '../activity-log/feed-actor';
import {
    ActivityActionType,
    ActivityStatus,
    type CreateActivityLogDto,
} from '../entities/activity-log.types';
import { assertNoSecrets } from '../utils/secret-scan';
import { readAgentFleetBlock } from '../fleet/session-git/agent-fleet-block';
import {
    ContextFileHistoryService,
    type ContextFileAuthor,
    type ContextFileOwner,
} from './context-file-history.service';

/**
 * The five canonical Agent files (architecture/agent-yml-manifest-schema.md
 * §1). Used as a discriminated union for both controller arg validation
 * and the on-row column it maps to in DB-inline (tenant) mode.
 */
export type AgentFileName = 'SOUL.md' | 'AGENTS.md' | 'HEARTBEAT.md' | 'TOOLS.md' | 'agent.yml';

export const AGENT_FILE_NAMES: ReadonlyArray<AgentFileName> = [
    'SOUL.md',
    'AGENTS.md',
    'HEARTBEAT.md',
    'TOOLS.md',
    'agent.yml',
];

const MAX_FILE_BYTES = 64 * 1024; // 64 KB per file (spec §5.10a / §5.6.6).

const VERSIONS_PAGE_DEFAULT = 20;
const VERSIONS_PAGE_MAX = 50;

/** One earlier (or the current) text of an Agent file, as the list shows it. */
export interface AgentFileVersion {
    id: string;
    /** ISO 8601. The last save that went into this version. */
    savedAt: string;
    /** `system`: the text was there before versions were kept, or it came with an import. */
    authorKind: ContextFileAuthorKind;
    /** The person who asks wrote it. */
    byYou: boolean;
    characters: number;
    /** The text the file has now. */
    current: boolean;
}

export interface RestoredAgentFile {
    newHash: string;
    /** The hash right before: a client that knows it knows the other four files did not change. */
    replacedHash: string;
    body: string;
}

export interface AgentFileVersionPage {
    data: AgentFileVersion[];
    meta: { total: number; limit: number; offset: number };
}

/**
 * AgentFileService — read/write the five canonical Agent files.
 *
 * v1 storage policy (ADR-008):
 *   - TENANT scope → DB-inline (5 TEXT columns on the agents row).
 *   - MISSION / IDEA / WORK scope → Git mode via `GitFacadeService.commit()`
 *     on the scope's repo at `.works/agents/<slug>/<name>`.
 *
 * Security mitigations applied on every write:
 *   - path / name validated against `AGENT_FILE_NAMES` allow-list
 *     (T3 — path traversal mitigation).
 *   - body secret-scanned (T4 hard-reject mode — agent files are
 *     deliberate authoring; redact mode is for chat / task description).
 *   - optimistic concurrency via `expectedHash` arg (T10).
 *   - max 64 KB per file (NFR-6).
 *
 * On every successful write:
 *   - `agents.contentHash` is recomputed as sha256 of the canonical
 *     5-file concatenation (used as ETag).
 *   - `AGENT_FILE_EDITED` activity row is logged with prevHash + newHash +
 *     diff (truncated to 5 KB) in `details`.
 *
 * Git mode for Mission/Work-scoped Agents is intentionally STUBBED in
 * v1's Phase 4 — the wiring needs the scope repo's clone path resolver
 * and a committer identity, which depend on the `GitFacadeService`
 * surface we'll thread through in Phase 6 alongside the heartbeat
 * dispatcher (which also needs scope-repo access). Until then, Git-mode
 * writes throw a clear error so the UI surfaces "stored in account"
 * mode only. Tenant-scope users see the full feature today.
 */
@Injectable()
export class AgentFileService {
    private readonly logger = new Logger(AgentFileService.name);

    constructor(
        private readonly agents: AgentRepository,
        // ActivityLogService is optional so the service can be unit-tested
        // without the entire activity-log module DI graph. In production
        // the ActivityLogModule provides it.
        @Optional() private readonly activityLog?: ActivityLogService,
        // Optional for the same reason. AgentsModule provides it.
        @Optional() private readonly history?: ContextFileHistoryService,
    ) {}

    async read(
        userId: string,
        agentId: string,
        name: AgentFileName,
    ): Promise<{
        name: AgentFileName;
        body: string;
        hash: string;
        storage: 'git' | 'db';
    }> {
        this.assertValidName(name);
        const agent = await this.requireOwned(userId, agentId);

        // FU-14 — DB-inline is now the universal fallback. Git-mode
        // reads land when (a) the new `GitFacadeService.getRepoDir`
        // helper resolves for the Agent's scope and (b) the operator
        // explicitly opts the Agent into git storage. Until then, all
        // scopes share the inline columns + ETag flow, which means
        // Mission/Work/Idea-scoped Agents created post-FU-14 stop
        // throwing "Git-mode lands in Phase 6" on every file read.
        const body = this.readInline(agent, name) ?? '';
        return { name, body, hash: agent.contentHash ?? '', storage: 'db' };
    }

    async write(args: {
        userId: string;
        agentId: string;
        name: AgentFileName;
        body: string;
        expectedHash?: string;
        /**
         * Who is saving. Omitted, it is the signed-in user (the Instructions
         * tab, agent templates, company import). The agent's own
         * `editAgentFile` tool passes `'agent'`, so the activity record names
         * the agent as the actor rather than the user who owns it.
         */
        actor?: 'user' | 'agent';
        /**
         * The run an agent-authored save happened in. Recorded as
         * `details.runId` when it is a uuid, so the record opens that run.
         */
        runId?: string;
        /** The earlier version whose text this is. Set by {@link restoreVersion}. */
        restoredVersionId?: string;
        /**
         * The person saw both texts of a file that changed meanwhile and chose this one. The
         * replaced text then stays a version, also when it is a minute old and from the same person.
         */
        keepReplaced?: boolean;
    }): Promise<{ newHash: string }> {
        const { userId, agentId, name, body, expectedHash } = args;
        this.assertValidName(name);
        this.assertSize(body);
        assertNoSecrets(body, `Agent file ${name}`);
        this.assertFleetBlock(name, body);

        const agent = await this.requireOwned(userId, agentId);
        const actor = this.activityActor(agent, args.actor, args.runId);

        // Optimistic concurrency: only enforce if caller supplied a hash.
        if (expectedHash !== undefined && (agent.contentHash ?? '') !== expectedHash) {
            await this.activityLog?.log({
                userId,
                actionType: ActivityActionType.AGENT_FILE_REVERTED,
                action: 'agent_file_reverted',
                status: ActivityStatus.FAILED,
                summary: agentSummaryLine(
                    agent.name,
                    `${name} not saved, it was changed elsewhere`,
                ),
                ...actor.fields,
                details: {
                    agentId: agent.id,
                    agentName: agent.name,
                    name,
                    expectedHash,
                    currentHash: agent.contentHash ?? null,
                    ...actor.details,
                },
            });
            throw new BadRequestException(
                `Agent file was modified elsewhere — reload and try again (etag mismatch).`,
            );
        }

        // FU-14 — DB-inline is now the universal fallback for writes
        // too. Git-mode writes will land when `GitFacadeService.getRepoDir`
        // resolves for the Agent's scope AND the operator opts in;
        // until then, all scopes share the same path. Eliminates the
        // throw-by-default behaviour for non-tenant Agents.
        void AgentScope; // ensure import stays for the typed enum reference below.

        // Build the new full row state (only one MD field changes).
        // Review-fix C4: pass `agent` as the base so unchanged file
        // columns fall through to their existing values inside hashOf.
        // Without the base arg, hashOf treats every column except the
        // freshly-edited one as empty, corrupting all subsequent ETag
        // checks (any second write would throw "etag mismatch" until
        // the user reloads).
        const prevHash = agent.contentHash ?? null;
        const updates = this.computeInlineUpdates(agent, name, body);
        const newHash = this.hashOf(updates, agent);
        if (expectedHash !== undefined) {
            // Atomic compare-and-set on the hash the caller saw: a concurrent
            // edit that landed between the read above and this write makes
            // the update match nothing, and this caller is refused instead of
            // silently overwriting the newer content (an owner-approved agent
            // edit replayed over an owner's own later change included).
            const applied = await this.agents.updateByIdIfContentHash(agent.id, expectedHash, {
                ...updates,
                contentHash: newHash,
            });
            if (!applied) {
                throw new BadRequestException(
                    `Agent file was modified elsewhere — reload and try again (etag mismatch).`,
                );
            }
        } else {
            await this.agents.updateById(agent.id, { ...updates, contentHash: newHash });
        }

        await this.recordVersion(agent, args);

        // Activity row — captured before throwing if logger unavailable, so we
        // don't fail the write if telemetry is wedged.
        try {
            await this.activityLog?.log({
                userId,
                actionType: ActivityActionType.AGENT_FILE_EDITED,
                action: 'agent_file_edited',
                status: ActivityStatus.COMPLETED,
                summary: agentSummaryLine(agent.name, `${name} edited`),
                ...actor.fields,
                details: {
                    agentId: agent.id,
                    agentName: agent.name,
                    name,
                    prevHash,
                    newHash,
                    diff: this.makeDiffSummary(this.readInline(agent, name) ?? '', body),
                    ...this.restoredDetails(args.restoredVersionId),
                    ...actor.details,
                },
            });
        } catch (err) {
            this.logger.warn(
                `Failed to log AGENT_FILE_EDITED activity for agent=${agent.id}: ${
                    err instanceof Error ? err.message : String(err)
                }`,
            );
        }

        return { newHash };
    }

    /**
     * Prompt-injection hardening — run every check {@link write} would run on
     * an AGENT-authored edit, without writing anything, and describe what the
     * edit would change.
     *
     * The `editAgentFile` chat tool no longer writes: the five files are
     * re-injected as trusted identity into every later run, so a single
     * injected instruction that rewrote SOUL.md would persist forever. The
     * tool calls this, files the full proposed body as an owner-approval
     * proposal, and the approved body is written later through {@link write}
     * with `expectedHash: baseHash` — so a file that changed in between is
     * refused rather than overwritten by a stale proposal.
     *
     * Throws exactly what `write` would throw for the same input (bad name,
     * over 64 KB, a secret in the body, a foreign agent, an etag mismatch).
     */
    async validateProposedWrite(args: {
        userId: string;
        agentId: string;
        name: AgentFileName;
        body: string;
        expectedHash?: string;
    }): Promise<{
        baseHash: string;
        agentSlug: string;
        previousChars: number;
        addedChars: number;
        removedChars: number;
        changed: boolean;
    }> {
        const { userId, agentId, name, body, expectedHash } = args;
        this.assertValidName(name);
        this.assertSize(body);
        assertNoSecrets(body, `Agent file ${name}`);
        this.assertFleetBlock(name, body);
        const agent = await this.requireOwned(userId, agentId);
        if (expectedHash !== undefined && (agent.contentHash ?? '') !== expectedHash) {
            throw new BadRequestException(
                `Agent file was modified elsewhere — reload and try again (etag mismatch).`,
            );
        }
        const current = this.readInline(agent, name) ?? '';
        const diff = this.makeDiffSummary(current, body);
        return {
            baseHash: agent.contentHash ?? '',
            agentSlug: agent.slug,
            previousChars: current.length,
            addedChars: diff.addedChars,
            removedChars: diff.removedChars,
            changed: current !== body,
        };
    }

    // ── earlier versions (AW-07, FR-38 and FR-39) ─────────────────

    async listVersions(
        userId: string,
        agentId: string,
        name: AgentFileName,
        page: { limit?: number; offset?: number } = {},
    ): Promise<AgentFileVersionPage> {
        this.assertValidName(name);
        const agent = await this.requireOwned(userId, agentId);
        const limit = clamp(page.limit ?? VERSIONS_PAGE_DEFAULT, 1, VERSIONS_PAGE_MAX);
        const offset = Math.max(0, page.offset ?? 0);
        const currentBody = this.readInline(agent, name) ?? '';
        const target = this.versionTarget(agent, name);
        const listed = await this.history?.list(target, currentBody, { limit, offset });
        const versions = listed?.versions ?? [];
        const data = versions.map((version) => ({
            id: version.id,
            savedAt: version.savedAt.toISOString(),
            authorKind: version.authorKind,
            byYou: version.authorKind === 'user' && version.authorUserId === userId,
            characters: version.characters,
            current: version.current,
        }));
        return { data, meta: { total: listed?.total ?? 0, limit, offset } };
    }

    async readVersion(
        userId: string,
        agentId: string,
        name: AgentFileName,
        versionId: string,
    ): Promise<{ id: string; savedAt: string; body: string }> {
        this.assertValidName(name);
        const agent = await this.requireOwned(userId, agentId);
        const version = await this.history?.get(this.versionTarget(agent, name), versionId);
        if (!version) {
            throw new NotFoundException(`This version of ${name} is not kept any more.`);
        }
        return { id: version.id, savedAt: version.savedAt.toISOString(), body: version.body };
    }

    /**
     * Make an earlier text the text of the file again. It is saved like any other text, so it
     * becomes the newest version and the text it replaces stays among the versions.
     */
    async restoreVersion(args: {
        userId: string;
        agentId: string;
        name: AgentFileName;
        versionId: string;
    }): Promise<RestoredAgentFile> {
        const { userId, agentId, name, versionId } = args;
        const { hash } = await this.read(userId, agentId, name);
        const { body } = await this.readVersion(userId, agentId, name, versionId);
        const { newHash } = await this.write({
            userId,
            agentId,
            name,
            body,
            expectedHash: hash,
            restoredVersionId: versionId,
        });
        return { newHash, replacedHash: hash, body };
    }

    /**
     * Keep a text among the versions without making it the text of the file: what a person had
     * written when they take the other version of a file that changed meanwhile.
     */
    async keepVersionAside(args: {
        userId: string;
        agentId: string;
        name: AgentFileName;
        body: string;
    }): Promise<{ kept: true }> {
        const { userId, agentId, name, body } = args;
        this.assertValidName(name);
        this.assertSize(body);
        assertNoSecrets(body, `Agent file ${name}`);
        const agent = await this.requireOwned(userId, agentId);
        if (!this.history) {
            throw new ServiceUnavailableException('Earlier versions are not available right now.');
        }
        const file = {
            target: this.versionTarget(agent, name),
            owner: this.versionOwner(agent),
            author: this.versionAuthor(agent, userId, 'user'),
        };
        await this.history.keepAside(file, body);
        return { kept: true };
    }

    /** The save itself is done here: a version that could not be written is logged, not thrown. */
    private async recordVersion(
        agent: Agent,
        save: {
            userId: string;
            name: AgentFileName;
            body: string;
            actor?: 'user' | 'agent';
            restoredVersionId?: string;
            keepReplaced?: boolean;
        },
    ): Promise<void> {
        const isRestored = save.restoredVersionId !== undefined;
        const keepsReplaced = save.keepReplaced === true;
        try {
            await this.history?.recordSave({
                target: this.versionTarget(agent, save.name),
                owner: this.versionOwner(agent),
                author: this.versionAuthor(agent, save.userId, save.actor),
                previousBody: this.readInline(agent, save.name) ?? '',
                previousSavedAt: agent.updatedAt ?? null,
                body: save.body,
                ownVersion: isRestored || keepsReplaced,
            });
        } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            this.logger.warn(
                `Failed to keep a version of ${save.name} for agent=${agent.id}: ${reason}`,
            );
        }
    }

    private versionTarget(agent: Agent, name: AgentFileName): ContextFileTarget {
        return { targetType: 'agent', targetId: agent.id, fileKey: name };
    }

    private versionOwner(agent: Agent): ContextFileOwner {
        return {
            userId: agent.userId,
            tenantId: agent.tenantId,
            organizationId: agent.organizationId,
            agentId: agent.id,
        };
    }

    private versionAuthor(
        agent: Agent,
        userId: string,
        actor: 'user' | 'agent' | undefined,
    ): ContextFileAuthor {
        if (actor === 'agent') return { kind: 'agent', agentId: agent.id };
        return { kind: 'user', userId };
    }

    private restoredDetails(versionId: string | undefined): { restoredVersionId?: string } {
        if (versionId === undefined) return {};
        return { restoredVersionId: versionId };
    }

    // ── helpers ───────────────────────────────────────────────────

    /**
     * The actor stamped on this save's activity records. `details.agentId`
     * is the agent whose files changed either way; only an agent-authored
     * save makes that agent the actor too.
     */
    private activityActor(
        agent: Agent,
        actor: 'user' | 'agent' | undefined,
        runId: string | undefined,
    ): {
        fields: Pick<CreateActivityLogDto, 'actorKind' | 'actorAgentId'>;
        details: { runId?: string };
    } {
        if (actor !== 'agent') {
            return { fields: { actorKind: 'user' }, details: {} };
        }
        return {
            fields: { actorKind: 'agent', actorAgentId: agent.id },
            details: isUuid(runId) ? { runId } : {},
        };
    }

    /**
     * FL-06 (spec FR-13, T-02): `agent.yml`'s optional `fleet` block — the
     * branch prefix and the action templates — must be well formed when it is
     * there (an action id that is not one of the seven is refused with the
     * field named). The rest of the file is the person's; it is not judged.
     */
    private assertFleetBlock(name: AgentFileName, body: string): void {
        if (name !== 'agent.yml') return;
        const { error } = readAgentFleetBlock(body);
        if (error) throw new BadRequestException(`agent.yml ${error.field}: ${error.message}`);
    }

    private assertValidName(name: string): asserts name is AgentFileName {
        if (!AGENT_FILE_NAMES.includes(name as AgentFileName)) {
            throw new BadRequestException(
                `Invalid file name "${name}". Allowed: ${AGENT_FILE_NAMES.join(', ')}.`,
            );
        }
    }

    private assertSize(body: string): void {
        const bytes = Buffer.byteLength(body, 'utf8');
        if (bytes > MAX_FILE_BYTES) {
            throw new BadRequestException(
                `File body is ${Math.round(bytes / 1024)} KB; max ${MAX_FILE_BYTES / 1024} KB.`,
            );
        }
    }

    private async requireOwned(userId: string, agentId: string): Promise<Agent> {
        const agent = await this.agents.findByIdAndUser(agentId, userId);
        if (!agent) {
            throw new NotFoundException(`Agent ${agentId} not found.`);
        }
        return agent;
    }

    private usesInlineStorage(agent: Agent): boolean {
        // Tenant scope always uses DB-inline (ADR-008). Mission/Work-scoped
        // Agents may have inline data if they were created before the
        // scope-repo wiring lands — read still works for those.
        return (
            agent.scope === AgentScope.TENANT ||
            [agent.soulMd, agent.agentsMd, agent.heartbeatMd, agent.toolsMd, agent.agentYml].some(
                (s) => s != null && s !== '',
            )
        );
    }

    private readInline(agent: Agent, name: AgentFileName): string | null {
        switch (name) {
            case 'SOUL.md':
                return agent.soulMd ?? null;
            case 'AGENTS.md':
                return agent.agentsMd ?? null;
            case 'HEARTBEAT.md':
                return agent.heartbeatMd ?? null;
            case 'TOOLS.md':
                return agent.toolsMd ?? null;
            case 'agent.yml':
                return agent.agentYml ?? null;
        }
    }

    private computeInlineUpdates(
        agent: Agent,
        name: AgentFileName,
        body: string,
    ): Partial<Pick<Agent, 'soulMd' | 'agentsMd' | 'heartbeatMd' | 'toolsMd' | 'agentYml'>> {
        const current = {
            soulMd: agent.soulMd ?? '',
            agentsMd: agent.agentsMd ?? '',
            heartbeatMd: agent.heartbeatMd ?? '',
            toolsMd: agent.toolsMd ?? '',
            agentYml: agent.agentYml ?? '',
        };
        switch (name) {
            case 'SOUL.md':
                return { soulMd: body };
            case 'AGENTS.md':
                return { agentsMd: body };
            case 'HEARTBEAT.md':
                return { heartbeatMd: body };
            case 'TOOLS.md':
                return { toolsMd: body };
            case 'agent.yml':
                return { agentYml: body };
        }
        void current;
        return {};
    }

    /**
     * sha256 of the canonical 5-file concatenation. Order: SOUL → AGENTS →
     * HEARTBEAT → TOOLS → agent.yml, joined by a sentinel that won't appear
     * in normal MD or YAML.
     */
    private hashOf(updates: Partial<Agent>, base?: Agent): string {
        const merged = {
            SOUL: updates.soulMd ?? base?.soulMd ?? '',
            AGENTS: updates.agentsMd ?? base?.agentsMd ?? '',
            HEARTBEAT: updates.heartbeatMd ?? base?.heartbeatMd ?? '',
            TOOLS: updates.toolsMd ?? base?.toolsMd ?? '',
            AGENT_YML: updates.agentYml ?? base?.agentYml ?? '',
        };
        const concat =
            merged.SOUL +
            'SOUL/AGENTS' +
            merged.AGENTS +
            'AGENTS/HEARTBEAT' +
            merged.HEARTBEAT +
            'HEARTBEAT/TOOLS' +
            merged.TOOLS +
            'TOOLS/AGENTYML' +
            merged.AGENT_YML;
        return createHash('sha256').update(concat, 'utf8').digest('hex');
    }

    private makeDiffSummary(
        prev: string,
        next: string,
    ): { addedChars: number; removedChars: number; sample: string } {
        const sample = next.slice(0, 5 * 1024);
        return {
            addedChars: Math.max(0, next.length - prev.length),
            removedChars: Math.max(0, prev.length - next.length),
            sample,
        };
    }
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}
