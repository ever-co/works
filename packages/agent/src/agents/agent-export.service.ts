import {
    BadRequestException,
    ConflictException,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityTarget, type ObjectLiteral } from 'typeorm';
import {
    AGENT_PERMISSIONS_DEFAULT,
    Agent,
    AgentAvatarMode,
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
    type AgentPermissions,
    type AgentTarget,
} from '../entities/agent.entity';
// Security (EW-711 #8): scope-entity classes used to verify the caller
// owns the target Mission/Idea/Work BEFORE an imported Agent is planted
// under that scope id. Reached via the shared DataSource (no new module
// wiring) — see `assertScopeOwned`.
import { Mission } from '../entities/mission.entity';
import { Work } from '../entities/work.entity';
import { WorkProposal } from '../entities/work-proposal.entity';
import { AgentRepository } from '../database/repositories/agent.repository';
import {
    ownershipStamp,
    ownershipScopeMatches,
    ownershipWhereWith,
    type OwnershipScope,
} from '../database/ownership-scope';
import { AgentBudgetRepository } from '../database/repositories/agent-budget.repository';
import { AgentMembershipRepository } from '../database/repositories/agent-membership.repository';
import { ContextFileHistoryService } from './context-file-history.service';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { agentActivitySummary } from '../activity-log/agent-activity-summary';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { createHash } from 'crypto';
import { losesLettersInSlug, slugifyOrHash, slugifyText } from '../utils/text.utils';
import { findNamePlace } from '../utils/free-slug';
import { AGENT_SLUG_PREFIX } from './agent-slug';
import { assertNoSecrets } from '../utils/secret-scan';
import { assertNoInjectionTokens } from '../utils/content-policy';
import type { AgentDto } from './types';
import { toAgentDto } from './types';
import { computeNextHeartbeat, isScheduledCadence } from './heartbeat-cron';
import { membershipRowsOf } from './agent-target-memberships';

// Security: per-file byte cap for imported instruction bodies. Mirrors
// the 64 KB `MAX_FILE_BYTES` limit enforced on the live-edit path
// (`AgentFileService.write` → `assertSize`). The import path previously
// only secret-scanned the bodies with no size bound, so a single
// envelope field could carry a multi-megabyte string that bloats the
// `agents` TEXT columns and forces a full-string scan in memory. Kept
// inline (and matched in value) to avoid coupling agent-export to
// agent-file at the module-construction layer.
const MAX_IMPORT_FILE_BYTES = 64 * 1024; // 64 KB per file (spec §5.10a / §5.6.6).
const SUPPORTED_AGENT_TARGET_TYPES = new Set(['mission', 'idea', 'work', 'wildcard']);

function isSupportedAgentTargetType(value: unknown): value is AgentTarget['type'] {
    return typeof value === 'string' && SUPPORTED_AGENT_TARGET_TYPES.has(value);
}

export const SCHEDULE_NOT_IMPORTED_WARNING =
    'The schedule was not imported because it has no upcoming time. Set a new one on the Agent.';

export const SCHEDULE_KEPT_WARNING =
    'The schedule was not imported because it has no upcoming time. The Agent keeps the one it had.';

export const SCHEDULE_TOO_LONG_NOT_IMPORTED_WARNING =
    'The schedule was not imported because it is longer than 64 characters. Set a new one on the Agent.';

export const SCHEDULE_TOO_LONG_KEPT_WARNING =
    'The schedule was not imported because it is longer than 64 characters. The Agent keeps the one it had.';

export const MEMBERSHIPS_NOT_SAVED_WARNING =
    'The teams of the Missions, Ideas and Works the Agent belongs to were not updated. Import the file again and replace the Agent.';

/** A renamed copy: importing the file again to replace would overwrite the Agent it was kept apart from. */
export const COPY_MEMBERSHIPS_NOT_SAVED_WARNING =
    'The teams of the Missions, Ideas and Works the Agent belongs to were not updated. Delete this Agent, then import the file again.';

/** The longest schedule an Agent stores, as a save allows. */
const CADENCE_MAX_LENGTH = 64;

/** Why a save would refuse an imported schedule. */
type ScheduleRefusal = 'too-long' | 'no-upcoming-time';

const SCHEDULE_NOT_IMPORTED_WARNINGS: Record<ScheduleRefusal, string> = {
    'too-long': SCHEDULE_TOO_LONG_NOT_IMPORTED_WARNING,
    'no-upcoming-time': SCHEDULE_NOT_IMPORTED_WARNING,
};

const SCHEDULE_KEPT_WARNINGS: Record<ScheduleRefusal, string> = {
    'too-long': SCHEDULE_TOO_LONG_KEPT_WARNING,
    'no-upcoming-time': SCHEDULE_KEPT_WARNING,
};

/**
 * Why a save would refuse the envelope's schedule, or null when it would accept it (none,
 * manual, or a schedule of at most 64 characters with an upcoming time). A refused schedule
 * is left out, so the rest of the Agent still imports.
 */
function scheduleRefusal(cadence: string | null): ScheduleRefusal | null {
    if (!isScheduledCadence(cadence)) {
        return null;
    }
    if (cadence.length > CADENCE_MAX_LENGTH) {
        return 'too-long';
    }
    const next = computeNextHeartbeat(cadence, new Date());
    if (next === null) {
        return 'no-upcoming-time';
    }
    return null;
}

interface AgentScopeTarget {
    missionId?: string | null;
    ideaId?: string | null;
    workId?: string | null;
}

function hasLatinLetterOrDigit(slug: string): boolean {
    return /[a-z0-9]/.test(slug);
}

/**
 * The slug an imported Agent takes: the one its name gives, else the one it was exported with. The
 * slug of a name in another alphabet leaves letters out and can be the slug of another Agent of the
 * same file, so there the exported one counts.
 */
function importSlugOf(envelope: AgentExportEnvelope): string {
    const { name, slug: exportedSlug } = envelope.identity;
    const nameSlug = slugifyText(name);
    if (hasLatinLetterOrDigit(nameSlug) && !losesLettersInSlug(name)) {
        return nameSlug;
    }
    const ownSlug = slugifyText(exportedSlug ?? '');
    if (hasLatinLetterOrDigit(ownSlug)) {
        return ownSlug;
    }
    return slugifyOrHash(name, AGENT_SLUG_PREFIX);
}

/** When an Agent on `cadence` runs next, counted from now, as a save sets it. */
function nextRunOf(cadence: string | null): Date | null {
    if (!isScheduledCadence(cadence)) {
        return null;
    }
    return computeNextHeartbeat(cadence, new Date());
}

/**
 * Review-fix I7: shared canonical-hash function. Mirrors the
 * algorithm in `AgentFileService.hashOf` so import-overwrite refresh
 * stays bit-identical with future Instructions-editor writes. Kept
 * inline here (and matched exactly) to avoid coupling agent-export
 * to agent-file at the module-construction layer; the file is
 * intentionally tiny.
 */
function computeContentHash(files: {
    soulMd?: string | null;
    agentsMd?: string | null;
    heartbeatMd?: string | null;
    toolsMd?: string | null;
    agentYml?: string | null;
}): string {
    const merged = {
        SOUL: files.soulMd ?? '',
        AGENTS: files.agentsMd ?? '',
        HEARTBEAT: files.heartbeatMd ?? '',
        TOOLS: files.toolsMd ?? '',
        AGENT_YML: files.agentYml ?? '',
    };
    const concat =
        merged.SOUL +
        'SOUL/AGENTS' +
        merged.AGENTS +
        'AGENTS/HEARTBEAT' +
        merged.HEARTBEAT +
        'HEARTBEAT/TOOLS' +
        merged.TOOLS +
        'TOOLS/AGENTYML' +
        merged.AGENT_YML;
    return createHash('sha256').update(concat, 'utf8').digest('hex');
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 6a.
 *
 * Per-Agent export/import envelope (spec §5.11, N5 override). Distinct
 * from the bulk account-transfer flow in ADR-008 (which round-trips
 * ALL tenant data via a sync repo) — this is for backing up / sharing
 * / migrating ONE Agent.
 *
 * `version` lets future readers detect older envelopes and run a
 * migration. v1 is the only existing shape; bump on any breaking
 * change to the wire format.
 *
 * `scope` is carried so an import at a different scope can be done by
 * hand-editing the envelope before re-uploading (use case: clone a
 * tenant CEO into a Mission as "MissionCEO").
 */
export interface AgentExportEnvelope {
    version: 1;
    meta: {
        exportedAt: string;
        /** Absent in a portable envelope. */
        sourceAgentId?: string;
        /** Absent in a portable envelope. */
        sourceUserId?: string;
        appVersion?: string;
    };
    identity: {
        name: string;
        slug: string;
        title: string | null;
        capabilities: string | null;
        scope: AgentScope;
    };
    model: {
        aiProviderId: string | null;
        modelId: string | null;
        maxSkillContextTokens: number;
        /**
         * Memory-recall injection toggle. Optional so pre-recall envelopes
         * keep importing; absent = leave the target Agent's own setting
         * alone. A deliberate `false` must survive an export/import round
         * trip — omitting it would silently re-enable recall on the
         * imported Agent. Applied only when it really is a boolean.
         */
        memoryRecallEnabled?: boolean;
    };
    runtime: {
        permissions: AgentPermissions;
        /**
         * The Missions, Ideas and Works the Agent is assigned to. Absent in a portable
         * envelope: a new Agent then starts without any, and an overwritten one keeps its own.
         */
        targets?: AgentTarget[] | null;
        heartbeatCadence: string | null;
        idleBehavior: AgentIdleBehavior;
        pauseAfterFailures: number;
    };
    avatar: {
        mode: AgentAvatarMode;
        icon: string | null;
        /**
         * Set when mode === image. v1 envelope carries the original
         * upload reference (uploadId). On import to a different tenant,
         * the platform falls back to initials mode if the upload id is
         * not visible to the importing user — keeping the envelope
         * importable without round-tripping the asset bytes inline.
         *
         * The spec contemplates inlining base64-encoded bytes in a
         * later iteration so an Agent can be shared cross-tenant with
         * its avatar intact; for now we keep the uploadId reference and
         * note the limitation.
         */
        imageUploadId: string | null;
    };
    files: {
        soulMd: string | null;
        agentsMd: string | null;
        heartbeatMd: string | null;
        toolsMd: string | null;
        agentYml: string | null;
    };
    skillBindings: Array<{
        skillSlug: string;
        priority: number;
        overrides?: Record<string, unknown>;
    }>;
    budget: Array<{
        intervalUnit: string;
        intervalCount: number;
        capCents: number | null;
        currency: string;
    }>;
}

export interface AgentExportOptions {
    /**
     * A file that may leave the workspace: without the ids of the Agent, of its owner, of what
     * it is assigned to and of its picture, and refused when a text looks like it holds a secret.
     */
    portable?: boolean;
}

/** The same envelope without any id that means something in the source workspace only. */
function toPortableEnvelope(envelope: AgentExportEnvelope): AgentExportEnvelope {
    const { sourceAgentId: _agent, sourceUserId: _user, ...meta } = envelope.meta;
    const { targets: _targets, ...runtime } = envelope.runtime;
    const hasPicture = envelope.avatar.mode === AgentAvatarMode.IMAGE;
    const mode = hasPicture ? AgentAvatarMode.INITIALS : envelope.avatar.mode;
    const avatar = { mode, icon: envelope.avatar.icon, imageUploadId: null };
    return { ...envelope, meta, runtime, avatar };
}

export type AgentImportConflictMode = 'skip' | 'overwrite' | 'rename';

export interface AgentImportOptions {
    /**
     * Override the envelope's stored scope. Allows the operator to
     * migrate an Agent between scopes (e.g. tenant → mission) at
     * import time without editing the envelope JSON.
     */
    overrideScope?: AgentScope;
    missionId?: string | null;
    ideaId?: string | null;
    workId?: string | null;
    onConflict?: AgentImportConflictMode;
}

/** A part of the envelope an import could not use. */
export type AgentImportPart = 'schedule' | 'memberships';

export interface AgentImportResult {
    created: AgentDto;
    conflictResolution: 'none' | 'skipped' | 'overwritten' | 'renamed';
    originalSlug: string;
    finalSlug: string;
    /** Parts of the envelope left out of the imported Agent, one sentence each. */
    warnings: string[];
    /** The same parts by name, for a client that words them itself. */
    leftOut: AgentImportPart[];
}

/** The five instruction files as an envelope carries them. */
type ImportedAgentFiles = Record<
    'soulMd' | 'agentsMd' | 'heartbeatMd' | 'toolsMd' | 'agentYml',
    string | null
>;

/**
 * Lives next to AgentsService — orchestrates per-Agent export +
 * import. Bulk account-transfer (ADR-008) is unrelated and ships in
 * Phase 19 with a different service.
 */
@Injectable()
export class AgentExportService {
    private readonly logger = new Logger(AgentExportService.name);

    constructor(
        private readonly agents: AgentRepository,
        private readonly memberships: AgentMembershipRepository,
        private readonly budgets: AgentBudgetRepository,
        @Optional() private readonly activityLog?: ActivityLogService,
        // Security (EW-711 #8): the raw Agent repository is already
        // registered by `AgentsModule`'s `TypeOrmModule.forFeature([Agent,
        // …])`, so this resolves to a live `Repository<Agent>` in
        // production with NO extra module wiring. We only use its
        // `.manager` (the shared DataSource EntityManager) to load the
        // target Mission/Idea/Work scope entity for an ownership check —
        // mirroring the existing `manager.getRepository(...)` pattern in
        // `github-app-installation-repository.repository.ts`. `@Optional()`
        // keeps hand-rolled unit harnesses (which `new` the service with
        // only the first four deps) constructing; the presence gate in
        // `assertScopeOwned` keeps the production check strict.
        @Optional()
        @InjectRepository(Agent)
        private readonly agentEntityRepo?: Repository<Agent>,
        // Optional like the two above. AgentsModule provides it.
        @Optional() private readonly history?: ContextFileHistoryService,
    ) {}

    async exportOne(
        userId: string,
        agentId: string,
        ownershipScope?: OwnershipScope,
        options: AgentExportOptions = {},
    ): Promise<AgentExportEnvelope> {
        const agent = await this.agents.findByIdAndUser(agentId, userId, ownershipScope);
        if (!agent) {
            throw new NotFoundException(`Agent ${agentId} not found.`);
        }

        // Review-fix I8: secret-scan every file body BEFORE serializing
        // the envelope. The import path already runs assertNoSecrets,
        // but a body written before the secret-scan landed (or by a
        // pre-PR-1017 import path) could otherwise leak credentials
        // through an export → off-platform → import round-trip. Hard
        // reject with a clear actionable message — the user can
        // scrub the file via the Instructions editor and re-export.
        const fileBodies: Array<[string, string | null | undefined]> = [
            ['SOUL.md', agent.soulMd],
            ['AGENTS.md', agent.agentsMd],
            ['HEARTBEAT.md', agent.heartbeatMd],
            ['TOOLS.md', agent.toolsMd],
            ['agent.yml', agent.agentYml],
        ];
        if (options.portable) {
            fileBodies.push(['title', agent.title], ['capabilities', agent.capabilities]);
        }
        for (const [name, body] of fileBodies) {
            if (typeof body === 'string' && body.length > 0) {
                assertNoSecrets(body, `export-envelope:${agent.slug}:${name}`);
            }
        }

        const budgetRow = await this.budgets.findByAgentId(agentId).catch(() => null);
        const budgetRows = budgetRow ? [budgetRow] : [];

        const envelope: AgentExportEnvelope = {
            version: 1,
            meta: {
                exportedAt: new Date().toISOString(),
                sourceAgentId: agent.id,
                sourceUserId: agent.userId,
                appVersion: process.env.APP_VERSION,
            },
            identity: {
                name: agent.name,
                slug: agent.slug,
                title: agent.title ?? null,
                capabilities: agent.capabilities ?? null,
                scope: agent.scope,
            },
            model: {
                aiProviderId: agent.aiProviderId ?? null,
                modelId: agent.modelId ?? null,
                maxSkillContextTokens: agent.maxSkillContextTokens,
                ...(typeof agent.memoryRecallEnabled === 'boolean'
                    ? { memoryRecallEnabled: agent.memoryRecallEnabled }
                    : {}),
            },
            runtime: {
                permissions: agent.permissions ?? AGENT_PERMISSIONS_DEFAULT,
                targets: agent.targets ?? null,
                heartbeatCadence: agent.heartbeatCadence ?? null,
                idleBehavior: agent.idleBehavior,
                pauseAfterFailures: agent.pauseAfterFailures,
            },
            avatar: {
                mode: agent.avatarMode,
                icon: agent.avatarIcon ?? null,
                imageUploadId: agent.avatarImageUploadId ?? null,
            },
            files: {
                soulMd: agent.soulMd ?? null,
                agentsMd: agent.agentsMd ?? null,
                heartbeatMd: agent.heartbeatMd ?? null,
                toolsMd: agent.toolsMd ?? null,
                agentYml: agent.agentYml ?? null,
            },
            skillBindings: [], // Phase 9 — skill bindings table ships then.
            budget: budgetRows.map((b: any) => ({
                intervalUnit: b.intervalUnit,
                intervalCount: b.intervalCount ?? 1,
                capCents: b.capCents ?? null,
                currency: b.currency ?? 'USD',
            })),
        };

        await this.logActivity({
            userId,
            agentId,
            agentName: agent.name,
            actionType: ActivityActionType.AGENT_EXPORTED,
        });

        if (options.portable) return toPortableEnvelope(envelope);
        return envelope;
    }

    /**
     * Whether importing the envelope in skip mode would be skipped: this account already has an
     * Agent with its name, in the scope it carries. The preview of an account import counts these.
     * An envelope the import refuses is not counted: it ends as an error instead.
     */
    async isImportSlugTaken(userId: string, envelope: AgentExportEnvelope): Promise<boolean> {
        if (this.accountImportSlugOf(envelope) === null) {
            return false;
        }
        const { conflict } = await this.findImportPlace(userId, envelope, envelope.identity.scope);
        return conflict !== null;
    }

    /**
     * The slug an account import gives the envelope, or null when that import refuses it before
     * it looks the slug up: an envelope that is not valid, or one that belonged to a Mission, an
     * Idea or a Work, which an account import does not place.
     */
    accountImportSlugOf(envelope: AgentExportEnvelope): string | null {
        try {
            this.assertValidEnvelope(envelope);
        } catch {
            return null;
        }
        if (envelope.identity.scope !== AgentScope.TENANT) {
            return null;
        }
        return importSlugOf(envelope);
    }

    async importOne(
        userId: string,
        envelope: AgentExportEnvelope,
        options: AgentImportOptions = {},
        ownershipScope?: OwnershipScope,
    ): Promise<AgentImportResult> {
        this.assertValidEnvelope(envelope);

        const scope = options.overrideScope ?? envelope.identity.scope;
        const missionId = options.missionId ?? null;
        const ideaId = options.ideaId ?? null;
        const workId = options.workId ?? null;

        // Re-run the scope ownership check (mirrors AgentsService.validateScopeOwnership).
        if (scope === AgentScope.TENANT && (missionId || ideaId || workId)) {
            throw new BadRequestException(
                'Tenant-scoped import must not carry missionId/ideaId/workId.',
            );
        }
        if (scope === AgentScope.MISSION && !missionId) {
            throw new BadRequestException('Mission-scoped import requires missionId option.');
        }
        if (scope === AgentScope.IDEA && !ideaId) {
            throw new BadRequestException('Idea-scoped import requires ideaId option.');
        }
        if (scope === AgentScope.WORK && !workId) {
            throw new BadRequestException('Work-scoped import requires workId option.');
        }

        // Security (EW-711 #8): IDOR — verify the caller OWNS the target
        // scope entity BEFORE planting an imported Agent under it. The
        // missionId/ideaId/workId values flow straight from controller
        // query params (`agents.controller.ts` import handler) into
        // `agents.create(...)` below; the shape-only checks above never
        // confirm the scope id belongs to this user, and the scope columns
        // are intentionally NOT FK-constrained (see `agent.entity.ts`), so
        // any authenticated user could otherwise create/plant an Agent
        // inside another user's Mission/Idea/Work. Mirror how sibling
        // services scope ownership (`MissionsService.findOrThrow`,
        // `WorkProposalRepository.findByIdForUser`): load the scope row by
        // (id, userId) and 404 — same not-found shape either way — when it
        // is missing or owned by someone else. Tenant scope has no target
        // id, so it is unaffected.
        await this.assertScopeOwned(userId, scope, { missionId, ideaId, workId }, ownershipScope);
        await this.assertTargetsOwned(userId, envelope.runtime.targets, ownershipScope);

        // Secret-scan every file body BEFORE persisting — same hard-reject
        // posture as live edits via AgentFileService.write.
        for (const [name, body] of Object.entries(envelope.files)) {
            if (typeof body === 'string' && body.length > 0) {
                // Security: enforce the same 64 KB per-file cap the
                // live-edit path applies (AgentFileService.assertSize),
                // BEFORE the secret-scan walks the whole string. Without
                // this an imported envelope could carry a multi-megabyte
                // body that bloats the agents TEXT columns and forces an
                // unbounded in-memory scan (DoS). Checked first so an
                // oversized body is rejected without being scanned.
                const bytes = Buffer.byteLength(body, 'utf8');
                if (bytes > MAX_IMPORT_FILE_BYTES) {
                    throw new BadRequestException(
                        `Imported file "${name}" is ${Math.round(
                            bytes / 1024,
                        )} KB; max ${MAX_IMPORT_FILE_BYTES / 1024} KB.`,
                    );
                }
                assertNoSecrets(body, `import-envelope:${name}`);
                // D11: reject imported instruction bodies that carry
                // chat-template control tokens (<|im_start|>, [INST], …) — a
                // shared/catalog Agent could otherwise inject a forged system
                // turn into the importer's runtime context.
                assertNoInjectionTokens(body, `import-envelope:${name}`);
            }
        }

        const mode = options.onConflict ?? 'rename';
        const { slug: originalSlug, conflict } = await this.findImportPlace(
            userId,
            envelope,
            scope,
            { missionId, ideaId, workId },
            ownershipScope,
        );

        let finalSlug = originalSlug;
        let conflictResolution: AgentImportResult['conflictResolution'] = 'none';
        const refusal = scheduleRefusal(envelope.runtime.heartbeatCadence);
        const scheduleLeftOut = refusal !== null;
        let heartbeatCadence = envelope.runtime.heartbeatCadence;
        if (scheduleLeftOut) {
            heartbeatCadence = null;
        }
        const warnings: string[] = [];
        const leftOut: AgentImportPart[] = [];
        if (scheduleLeftOut) {
            leftOut.push('schedule');
        }

        if (conflict) {
            if (mode === 'skip') {
                throw new ConflictException(
                    `Agent with slug "${originalSlug}" already exists in this scope — skip mode.`,
                );
            } else if (mode === 'overwrite') {
                // The uniqueness probe intentionally sees same-user rows in
                // every Organization because the durable index does too. An
                // overwrite, however, is an ownership-sensitive mutation:
                // re-resolve through the active scope and return the same
                // generic conflict when the colliding row is hidden.
                if (!ownershipScopeMatches(conflict, ownershipScope)) {
                    throw new ConflictException(
                        `Agent with slug "${originalSlug}" already exists in this scope.`,
                    );
                }
                // A refused save leaves the schedule as it was, and so does an
                // overwrite: writing none would stop an Agent that runs on its own.
                await this.applyEnvelopeToExisting(conflict, envelope, !scheduleLeftOut);
                if (refusal !== null) {
                    warnings.push(SCHEDULE_KEPT_WARNINGS[refusal]);
                }
                // As on a save: a file that says nothing about them leaves them alone.
                const fileHasTargets = envelope.runtime.targets !== undefined;
                if (fileHasTargets) {
                    const saved = await this.saveMemberships(conflict.id, envelope.runtime.targets);
                    if (!saved) {
                        warnings.push(MEMBERSHIPS_NOT_SAVED_WARNING);
                        leftOut.push('memberships');
                    }
                }
                conflictResolution = 'overwritten';
                const refreshed = (await this.agents.findByIdAndUser(
                    conflict.id,
                    userId,
                    ownershipScope,
                )) as Agent;
                await this.logActivity({
                    userId,
                    agentId: conflict.id,
                    agentName: refreshed.name,
                    actionType: ActivityActionType.AGENT_IMPORTED,
                });
                return {
                    created: toAgentDto(refreshed),
                    conflictResolution,
                    originalSlug,
                    finalSlug: originalSlug,
                    warnings,
                    leftOut,
                };
            } else {
                // rename
                finalSlug = await this.deriveUniqueSlug(
                    userId,
                    scope,
                    originalSlug,
                    { missionId, ideaId, workId },
                    ownershipScope,
                );
                conflictResolution = 'renamed';
            }
        }

        // Security (D9): clamp imported permissions to least-privilege.
        // The envelope's `runtime.permissions` is attacker-controllable
        // (it round-trips through an off-platform JSON file an importer
        // can hand-edit), so honouring it would let an import grant an
        // Agent ELEVATED capabilities the importer may not be entitled to
        // (privilege escalation across import). Start every imported Agent
        // at the all-false frozen default — the owner must explicitly
        // re-grant capabilities via the normal permissions UI after
        // vetting the imported Agent (which also starts in DRAFT). We
        // deliberately do NOT spread `envelope.runtime.permissions` here.
        const permissions: AgentPermissions = { ...AGENT_PERMISSIONS_DEFAULT };

        // Image uploads from a different tenant are not visible to this
        // user — fall back to initials so the import never 404s on a
        // dangling reference.
        const safeAvatarMode =
            envelope.avatar.mode === AgentAvatarMode.IMAGE && envelope.avatar.imageUploadId === null
                ? AgentAvatarMode.INITIALS
                : envelope.avatar.mode;

        if (refusal !== null) {
            warnings.push(SCHEDULE_NOT_IMPORTED_WARNINGS[refusal]);
        }
        const created = await this.agents.create({
            userId,
            ...ownershipStamp(ownershipScope),
            scope,
            missionId: scope === AgentScope.MISSION ? missionId : null,
            ideaId: scope === AgentScope.IDEA ? ideaId : null,
            workId: scope === AgentScope.WORK ? workId : null,
            name:
                finalSlug === originalSlug
                    ? envelope.identity.name
                    : `${envelope.identity.name} (imported)`,
            slug: finalSlug,
            title: envelope.identity.title,
            capabilities: envelope.identity.capabilities,
            aiProviderId: envelope.model.aiProviderId,
            modelId: envelope.model.modelId,
            maxSkillContextTokens: envelope.model.maxSkillContextTokens,
            // Recall toggle: apply only an explicit boolean (notably
            // `false`); absent in pre-recall envelopes → the column default.
            ...(typeof envelope.model.memoryRecallEnabled === 'boolean'
                ? { memoryRecallEnabled: envelope.model.memoryRecallEnabled }
                : {}),
            status: AgentStatus.DRAFT, // imported Agents always start in DRAFT — user vets before activating
            permissions,
            targets: envelope.runtime.targets ?? null,
            heartbeatCadence,
            idleBehavior: envelope.runtime.idleBehavior,
            pauseAfterFailures: envelope.runtime.pauseAfterFailures,
            errorCount: 0,
            avatarMode: safeAvatarMode,
            avatarIcon: safeAvatarMode === AgentAvatarMode.ICON ? envelope.avatar.icon : null,
            avatarImageUploadId:
                safeAvatarMode === AgentAvatarMode.IMAGE ? envelope.avatar.imageUploadId : null,
            soulMd: envelope.files.soulMd ?? null,
            agentsMd: envelope.files.agentsMd ?? null,
            heartbeatMd: envelope.files.heartbeatMd ?? null,
            toolsMd: envelope.files.toolsMd ?? null,
            agentYml: envelope.files.agentYml ?? null,
        } as Partial<Agent>);

        if (
            scope === AgentScope.TENANT &&
            envelope.runtime.targets &&
            envelope.runtime.targets.length > 0
        ) {
            const saved = await this.saveMemberships(created.id, envelope.runtime.targets);
            if (!saved) {
                const isRenamedCopy = conflictResolution === 'renamed';
                const warning = isRenamedCopy
                    ? COPY_MEMBERSHIPS_NOT_SAVED_WARNING
                    : MEMBERSHIPS_NOT_SAVED_WARNING;
                warnings.push(warning);
                leftOut.push('memberships');
            }
        }

        await this.logActivity({
            userId,
            agentId: created.id,
            agentName: created.name,
            actionType: ActivityActionType.AGENT_IMPORTED,
        });

        return {
            created: toAgentDto(created),
            conflictResolution,
            originalSlug,
            finalSlug,
            warnings,
            leftOut,
        };
    }

    // ── internals ─────────────────────────────────────────────────

    private assertValidEnvelope(envelope: AgentExportEnvelope): void {
        if (!envelope || typeof envelope !== 'object') {
            throw new BadRequestException('Envelope must be an object.');
        }
        if (envelope.version !== 1) {
            throw new BadRequestException(`Unsupported envelope version: ${envelope.version}`);
        }
        if (!envelope.identity?.name || typeof envelope.identity.name !== 'string') {
            throw new BadRequestException('Envelope identity.name is required.');
        }
        if (!Object.values(AgentScope).includes(envelope.identity.scope)) {
            throw new BadRequestException(
                `Envelope identity.scope is invalid: ${envelope.identity.scope}`,
            );
        }
        if (!envelope.runtime || typeof envelope.runtime !== 'object') {
            throw new BadRequestException('Envelope runtime is required.');
        }
        const targets = envelope.runtime.targets ?? null;
        if (targets !== null && !Array.isArray(targets)) {
            throw new BadRequestException('Envelope runtime.targets must be an array or null.');
        }
        for (const target of targets ?? []) {
            if (!target || typeof target !== 'object' || !isSupportedAgentTargetType(target.type)) {
                throw new BadRequestException('Envelope runtime.targets contains an invalid type.');
            }
            if (
                target.type !== 'wildcard' &&
                (typeof target.id !== 'string' || target.id.trim().length === 0)
            ) {
                throw new BadRequestException(`Imported ${target.type} target requires an id.`);
            }
        }
    }

    /**
     * Security (EW-711 #8): reject an import whose target scope entity is
     * not owned by `userId`. Loads the Mission / Idea (WorkProposal) /
     * Work row by `(id, userId)` via the shared DataSource and throws
     * `NotFoundException` (404 — does NOT leak whether the id exists, same
     * posture as `MissionsService.findOrThrow`) when the row is missing or
     * belongs to another user.
     *
     * TENANT scope carries no target id, so it is a no-op. When the raw
     * Agent repository isn't wired (hand-rolled unit tests `new` the
     * service without it) the check is skipped so those harnesses keep
     * working — production always injects it via
     * `TypeOrmModule.forFeature([Agent, …])`.
     */
    private async assertScopeOwned(
        userId: string,
        scope: AgentScope,
        ids: { missionId: string | null; ideaId: string | null; workId: string | null },
        ownershipScope?: OwnershipScope,
    ): Promise<void> {
        // TENANT scope carries no target id — nothing to own-check.
        if (scope === AgentScope.TENANT) return;

        // Resolve the scope entity + its target id. The shape checks in
        // `importOne` already guarantee the matching id is present, but we
        // re-guard defensively so a future caller can't slip a null past us.
        // `Ideas` are persisted as `WorkProposal` rows (owner column
        // `userId`); Mission + Work likewise expose a `userId` owner column.
        // `EntityTarget<ObjectLiteral>` keeps `getRepository` typing
        // entity-agnostic across the Mission / WorkProposal / Work trio
        // (all three carry an `id` + `userId` owner column).
        const entity: EntityTarget<ObjectLiteral> =
            scope === AgentScope.MISSION
                ? Mission
                : scope === AgentScope.IDEA
                  ? WorkProposal
                  : Work;
        const targetId =
            scope === AgentScope.MISSION
                ? ids.missionId
                : scope === AgentScope.IDEA
                  ? ids.ideaId
                  : ids.workId;
        if (!targetId) {
            // Defensive: shape validation should have caught this already.
            throw new BadRequestException(`Missing target id for ${scope}-scoped import.`);
        }

        await this.assertEntityOwned(
            userId,
            entity,
            targetId,
            `${scope} ${targetId}`,
            ownershipScope,
        );
    }

    /** Imported bulk targets cannot bypass AgentsService.addTarget ownership checks. */
    private async assertTargetsOwned(
        userId: string,
        targets: AgentTarget[] | null | undefined,
        ownershipScope?: OwnershipScope,
    ): Promise<void> {
        for (const target of targets ?? []) {
            let entity: EntityTarget<ObjectLiteral>;
            switch (target.type) {
                case 'wildcard':
                    continue;
                case 'mission':
                    entity = Mission;
                    break;
                case 'idea':
                    entity = WorkProposal;
                    break;
                case 'work':
                    entity = Work;
                    break;
                default:
                    throw new BadRequestException('Imported Agent target type is invalid.');
            }
            await this.assertEntityOwned(
                userId,
                entity,
                target.id,
                `${target.type} ${target.id}`,
                ownershipScope,
            );
        }
    }

    private async assertEntityOwned(
        userId: string,
        entity: EntityTarget<ObjectLiteral>,
        id: string,
        label: string,
        ownershipScope?: OwnershipScope,
    ): Promise<void> {
        // Skip only when the repo isn't wired (mock-only unit harnesses);
        // production resolves a live Repository<Agent> and its `.manager`
        // reaches every entity in the same DataSource.
        if (!this.agentEntityRepo) return;

        const ownedCount = await this.agentEntityRepo.manager.getRepository(entity).count({
            where: ownershipWhereWith<ObjectLiteral>(userId, ownershipScope, { id }),
        });
        if (ownedCount === 0) {
            throw new NotFoundException(`${label} not found.`);
        }
    }

    /**
     * Put the Agent into the teams its targets name. Answers whether that worked: the Agent is
     * imported by then, so a failure is said with the result and undoes nothing.
     */
    private async saveMemberships(
        agentId: string,
        targets: AgentTarget[] | null | undefined,
    ): Promise<boolean> {
        try {
            await this.memberships.replaceForAgent(agentId, membershipRowsOf(targets));
            return true;
        } catch (err) {
            this.logger.warn(
                `Could not save the memberships of agent=${agentId} on import: ${err}`,
            );
            return false;
        }
    }

    private async applyEnvelopeToExisting(
        target: Agent,
        envelope: AgentExportEnvelope,
        writeSchedule: boolean,
    ): Promise<void> {
        // Review-fix I7: recompute contentHash so subsequent
        // Instructions-editor writes (which use expectedHash for
        // optimistic concurrency) don't fail with a stale-hash mismatch
        // against the now-overwritten file bodies.
        const files = {
            soulMd: envelope.files.soulMd ?? null,
            agentsMd: envelope.files.agentsMd ?? null,
            heartbeatMd: envelope.files.heartbeatMd ?? null,
            toolsMd: envelope.files.toolsMd ?? null,
            agentYml: envelope.files.agentYml ?? null,
        };
        // PASS-4 review fix (HIGH): apply the same safeAvatarMode
        // normalization used on the create path. Cross-tenant image
        // uploads from a different user's tenant aren't visible to
        // THIS user — falling back to INITIALS prevents a dangling
        // reference. The second-pass fix added the avatar fields to
        // the patch but bypassed this guard.
        const safeAvatarMode =
            envelope.avatar.mode === AgentAvatarMode.IMAGE && envelope.avatar.imageUploadId === null
                ? AgentAvatarMode.INITIALS
                : envelope.avatar.mode;
        const patch: Partial<Agent> = {
            name: envelope.identity.name,
            title: envelope.identity.title,
            capabilities: envelope.identity.capabilities,
            aiProviderId: envelope.model.aiProviderId,
            modelId: envelope.model.modelId,
            maxSkillContextTokens: envelope.model.maxSkillContextTokens,
            // Recall toggle on the overwrite path too — explicit boolean
            // only, so an old envelope can't silently re-enable recall on
            // an existing Agent that deliberately turned it off.
            ...(typeof envelope.model.memoryRecallEnabled === 'boolean'
                ? { memoryRecallEnabled: envelope.model.memoryRecallEnabled }
                : {}),
            // Security (D9): clamp imported permissions to least-privilege
            // on the overwrite path too — the envelope is attacker-editable,
            // so an overwrite import must NOT silently elevate an existing
            // Agent beyond the all-false frozen default. Mirrors the
            // create-path clamp in `importOne`; the owner re-grants
            // explicitly after vetting. Deliberately not the envelope value.
            permissions: { ...AGENT_PERMISSIONS_DEFAULT },
            idleBehavior: envelope.runtime.idleBehavior,
            pauseAfterFailures: envelope.runtime.pauseAfterFailures,
            soulMd: files.soulMd,
            agentsMd: files.agentsMd,
            heartbeatMd: files.heartbeatMd,
            toolsMd: files.toolsMd,
            agentYml: files.agentYml,
            contentHash: computeContentHash(files),
            avatarMode: safeAvatarMode,
            avatarIcon: safeAvatarMode === AgentAvatarMode.ICON ? envelope.avatar.icon : null,
            avatarImageUploadId:
                safeAvatarMode === AgentAvatarMode.IMAGE ? envelope.avatar.imageUploadId : null,
        };
        if (envelope.runtime.targets !== undefined) {
            patch.targets = envelope.runtime.targets;
        }
        if (writeSchedule) {
            patch.heartbeatCadence = envelope.runtime.heartbeatCadence;
            // As on a save: an active Agent given a new schedule runs at its
            // next time, not at the time the old schedule had set. A file
            // without the field leaves the schedule as it was.
            const fileHasSchedule = envelope.runtime.heartbeatCadence !== undefined;
            const differsFromAgent =
                envelope.runtime.heartbeatCadence !== (target.heartbeatCadence ?? null);
            const scheduleChanged = fileHasSchedule && differsFromAgent;
            const runsOnSchedule = target.status === AgentStatus.ACTIVE;
            if (scheduleChanged && runsOnSchedule) {
                patch.nextHeartbeatAt = nextRunOf(envelope.runtime.heartbeatCadence);
            }
        }
        await this.agents.updateById(target.id, patch);
        await this.keepReplacedFiles(target, files);
    }

    /** An import that overwrites an Agent replaces its files: the texts it had stay as versions. */
    private async keepReplacedFiles(target: Agent, files: ImportedAgentFiles): Promise<void> {
        const saves = [
            { fileKey: 'SOUL.md', before: target.soulMd, after: files.soulMd },
            { fileKey: 'AGENTS.md', before: target.agentsMd, after: files.agentsMd },
            { fileKey: 'HEARTBEAT.md', before: target.heartbeatMd, after: files.heartbeatMd },
            { fileKey: 'TOOLS.md', before: target.toolsMd, after: files.toolsMd },
            { fileKey: 'agent.yml', before: target.agentYml, after: files.agentYml },
        ];
        const owner = {
            userId: target.userId,
            tenantId: target.tenantId,
            organizationId: target.organizationId,
            agentId: target.id,
        };
        try {
            for (const { fileKey, before, after } of saves) {
                await this.history?.recordSave({
                    target: { targetType: 'agent', targetId: target.id, fileKey },
                    owner,
                    author: { kind: 'user', userId: target.userId },
                    previousBody: before ?? '',
                    previousSavedAt: target.updatedAt ?? null,
                    body: after ?? '',
                    ownVersion: true,
                });
            }
        } catch (err) {
            this.logger.warn(`Could not keep the replaced files of agent=${target.id}: ${err}`);
        }
    }

    /**
     * The slug an imported Agent takes, or the Agent that is there already under its name. An Agent
     * with another name is no conflict, even when both names give one slug.
     */
    private async findImportPlace(
        userId: string,
        envelope: AgentExportEnvelope,
        scope: AgentScope,
        target: AgentScopeTarget = {},
        ownershipScope?: OwnershipScope,
    ): Promise<{ slug: string; conflict: Agent | null }> {
        const wantedSlug = importSlugOf(envelope);
        const place = await findNamePlace({
            name: envelope.identity.name,
            slug: wantedSlug,
            prefix: AGENT_SLUG_PREFIX,
            findEntries: () => this.agents.findNamesInScope(userId, scope, target),
            findHolder: (candidate) =>
                this.agents.findByUserIdAndSlug(userId, scope, candidate, target, ownershipScope),
        });
        if (place.takenBy === null) {
            return { slug: place.slug, conflict: null };
        }
        const conflict = await this.agents.findById(place.takenBy.id);
        return { slug: conflict?.slug ?? wantedSlug, conflict };
    }

    private async deriveUniqueSlug(
        userId: string,
        scope: AgentScope,
        base: string,
        ids: { missionId: string | null; ideaId: string | null; workId: string | null },
        ownershipScope?: OwnershipScope,
        maxAttempts = 200,
    ): Promise<string> {
        for (let i = 2; i <= maxAttempts; i++) {
            const candidate = `${base}-${i}`;
            const existing = await this.agents.findByUserIdAndSlug(
                userId,
                scope,
                candidate,
                ids,
                ownershipScope,
            );
            if (!existing) return candidate;
        }
        throw new ConflictException(
            `Could not derive a unique slug for "${base}" after ${maxAttempts} attempts.`,
        );
    }

    private async logActivity(args: {
        userId: string;
        agentId: string;
        /** Kept on the row: the person is its actor, so nothing else names the Agent later. */
        agentName: string;
        actionType: ActivityActionType;
    }): Promise<void> {
        if (!this.activityLog) return;
        try {
            // Post-rebase fix: develop's CreateActivityLogDto dropped
            // `resourceType` + `resourceId` (now lives under `details`),
            // and `ActivityStatus.SUCCESS` was renamed `COMPLETED`.
            await this.activityLog.log({
                userId: args.userId,
                action: args.actionType,
                actionType: args.actionType,
                status: ActivityStatus.COMPLETED,
                summary: agentActivitySummary(args.actionType, args.agentName),
                details: {
                    agentName: args.agentName,
                    resourceType: 'agent',
                    resourceId: args.agentId,
                },
            });
        } catch (err) {
            this.logger.warn(`Failed to log activity ${args.actionType}: ${err}`);
        }
    }
}
