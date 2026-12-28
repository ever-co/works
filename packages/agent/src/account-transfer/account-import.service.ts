import { Injectable, Logger, Optional } from '@nestjs/common';
import pMap from 'p-map';
import { DataSource } from 'typeorm';
import { WorkRepository } from '../database/repositories/work.repository';
import { WorkMemberRepository } from '../database/repositories/work-member.repository';
import { WorkCustomDomainRepository } from '../database/repositories/work-custom-domain.repository';
import { UserPluginRepository } from '../plugins/repositories/user-plugin.repository';
import { WorkPluginRepository } from '../plugins/repositories/work-plugin.repository';
import { PluginRepository } from '../plugins/repositories/plugin.repository';
import {
    loadRegisteredPlugins,
    PluginRegistryService,
} from '../plugins/services/plugin-registry.service';
import { UserRepository } from '../database/repositories/user.repository';
import { WorkAdvancedPromptsRepository } from '../database/repositories/work-advanced-prompts.repository';
import { WorkScheduleRepository } from '../database/repositories/work-schedule.repository';
import type { GitCommitter, GitRepository } from '@ever-works/plugin';
import { GitFacadeService, NoGitCredentialsError } from '../facades/git.facade';
import {
    assertCreatedRepositoryTarget,
    isRepositoryNotFoundError,
} from '../utils/git-repository.utils';
import { cloneFreshRepository } from '../utils/fresh-repository-clone.utils';
import { commitAndPushChange, hasUnsentCommit } from '../utils/git-push.utils';
import { inTurnOnSharedCheckout, type SharedCheckout } from '../utils/shared-checkout.utils';
import { recordCreatedContentRepository } from '../works/content-repository-ownership';
import { DataRepository } from '../generators/data-generator/data-repository';
import { UserPluginEntity } from '../plugins/entities/user-plugin.entity';
import type {
    AccountExportPayload,
    ImportPreview,
    ImportConflict,
    ConflictResolution,
    ImportResult,
    ImportRepositoryToCreate,
    ExportedWork,
    ExportedWorkPlugin,
} from './types';
import { containsMaskedSecrets, MASKED_SECRET_PREFIX } from './types';
import { AgentsSkillsTasksImportService } from './agents-skills-tasks-import.service';
import { AccountImportSkipCounter } from './account-import-skips';
import { isImportableWorkSlug, unusableWorkSlugWarning } from './importable-work-slug';
import {
    awaitsImportedContent,
    fileOwnerOf,
    hasMarkdownTemplate,
    hasRepositoryContent,
    hasSiteConfig,
} from './imported-work';
import type { AccountExportV2Tail } from './agents-skills-tasks-types';
import {
    DEFAULT_TAIL_IMPORT_OPTIONS,
    readImportTail,
    recordTailSummary,
} from './account-import-tail';
import { sanitizePrompt } from '../utils/sanitize.util';
import { getErrorMessage } from '../utils/error.util';
import {
    matchPlatformRootDomain,
    platformDomainRefusalMessage,
    platformIngressHostRefusalMessage,
} from '../utils/platform-host';
import {
    K8S_INGRESS_HOST_SETTING,
    refusedK8sIngressHostRoot,
} from '../plugins/services/k8s-ingress-host.rule';
import { config } from '../config';
import { normalizeCreateWorkKind, type Work, type WorkKind } from '../entities/work.entity';
import {
    isAppWorkKind,
    WORK_CHECKS_POLICIES,
    WORK_EXTERNAL_REF_KINDS,
    WORK_EXTERNAL_REFS_MAX_PER_KIND,
    WORK_KINDS,
    type ItemData,
    type WorkChecksPolicy,
    type WorkExternalRefs,
} from '@ever-works/contracts';
import type { User } from '../entities/user.entity';
import {
    ONBOARDING_DEFAULT_STATE,
    ROLE_OPTIONS,
    TEAM_SIZE_OPTIONS,
    type OnboardingWizardStateV2,
} from '@ever-works/contracts/api';

/**
 * Canonical slug shape (matches the work/item DTO `@Matches` rule and
 * `ItemImportService.SLUG_PATTERN`). Item/comparison slugs from an
 * imported payload are written to disk as directory/file names by
 * `DataRepository.writeItem`/`writeComparison*` (which `path.join` the
 * raw slug onto the clone dir with no confinement), so a slug containing
 * `..`/`/` segments would let an attacker-supplied export escape the
 * cloned data repo and write attacker-controlled content elsewhere on
 * the host (zip-slip / path traversal → arbitrary file write). Enforcing
 * this whitelist before any write keeps malicious slugs out of the
 * filesystem while leaving every legitimate export unchanged.
 */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The storage whose one repository the platform makes itself; an import never creates it. */
const EVER_WORKS_GIT_STORAGE = 'ever-works-git';

/** The Git connection settings, as the person finds them in the app. */
const GIT_PROVIDERS_SETTINGS = 'Settings > Git Providers';

const CONNECT_GIT_PROVIDER = `no Git account is connected. Connect one in ${GIT_PROVIDERS_SETTINGS}, then import the file again.`;

/** How many repositories the import check asks about at once, so a large file stays quick. */
const FORECAST_CONCURRENCY = 6;

/**
 * Import-specific kind normalization. `normalizeCreateWorkKind` maps
 * UNKNOWN strings to `'default'` (right for the create endpoint), but on an
 * import-overwrite that would let a tampered payload RESET an existing
 * work's kind. Here an unrecognized value is treated as absent instead —
 * only strings that name a real kind (or the `landing` alias) are applied.
 */
function normalizeImportedWorkKind(value: unknown): WorkKind | undefined {
    if (typeof value !== 'string' || !value.trim()) {
        return undefined;
    }
    const raw = value.trim().toLowerCase();
    const recognized = raw === 'landing' || (WORK_KINDS as readonly string[]).includes(raw);
    const normalized = recognized ? normalizeCreateWorkKind(value) : undefined;
    // APW-01 T41 (FR-54, lane aw-safety 2026-10-26): `app` is never applied by an import — an App
    // Work is only ever created through its own create path (fork / private copy / link, the
    // runtime target, the App spec), and an archive cannot carry any of that. `importWork` skips
    // an entry that claims the kind before it reaches this function's result.
    return normalized === APP_WORK_KIND ? undefined : normalized;
}

/** APW-01 T41 — the kind an import may neither create nor convert to or from. */
const APP_WORK_KIND = 'app';

/** APW-01 T41 — the per-entry skip reason the import report carries (FR-54). */
export const APP_KIND_NOT_IMPORTABLE = 'app_kind_not_importable';

/** `true` when an exported entry claims `kind: 'app'` (raw value, before any normalization). */
function claimsAppWorkKind(value: unknown): boolean {
    return typeof value === 'string' && value.trim().toLowerCase() === APP_WORK_KIND;
}

/**
 * APW-11 FR-19 — `appLauncherExposed` is applied only as one of its three real
 * states: `true`, `false`, or `null` (the kind default, a permanent state of its
 * own). `undefined` (an old payload) leaves the existing Work alone, and any
 * other value is dropped rather than coerced, the same drop-if-unrecognized
 * posture as `normalizeImportedWorkKind`.
 */
function isImportableLauncherExposure(value: unknown): value is boolean | null {
    return typeof value === 'boolean' || value === null;
}

/**
 * Quality-gate fields arrive from user-supplied JSON, so they follow the
 * same posture as `normalizeImportedWorkKind`: drop-if-unrecognized, never
 * default-if-unrecognized. A tampered `checksPolicy` must not be able to
 * reset an existing Work's enforcement, and an out-of-range attempts
 * budget is treated as absent rather than clamped — clamping would launder
 * a bogus payload value into a legitimate-looking setting.
 */
function normalizeImportedChecksPolicy(value: unknown): WorkChecksPolicy | undefined {
    return typeof value === 'string' && (WORK_CHECKS_POLICIES as readonly string[]).includes(value)
        ? (value as WorkChecksPolicy)
        : undefined;
}

/** Gate-attempt budget: integers within the resolve-time clamp range only. */
function normalizeImportedMaxGateAttempts(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
        ? value
        : undefined;
}

/** Cadences accepted for `users.digestFrequency` (drop-if-unrecognized). */
const DIGEST_FREQUENCIES: readonly string[] = ['off', 'daily', 'weekly'];

const ROLE_IDS: readonly string[] = ROLE_OPTIONS.map((option) => option.id);
const TEAM_SIZE_IDS: readonly string[] = TEAM_SIZE_OPTIONS.map((option) => option.id);

/**
 * Onboarding roles from an untrusted payload. Arrays only ever import as
 * arrays; entries outside `ROLE_OPTIONS` are DROPPED (never defaulted, never
 * stored verbatim) so a hand-edited export can't plant unknown ids into the
 * suggestion surfaces that read this list. An array that survives filtering
 * with zero entries is still meaningful — it means "the user cleared their
 * answers" — so it is kept; a non-array is treated as absent.
 */
function normalizeImportedRoles(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const seen = new Set<string>();
    for (const entry of value) {
        if (typeof entry === 'string' && ROLE_IDS.includes(entry)) seen.add(entry);
    }
    return [...seen];
}

/** Team size: a single known id, or absent. Drop-if-unrecognized. */
function normalizeImportedTeamSize(value: unknown): string | undefined {
    return typeof value === 'string' && TEAM_SIZE_IDS.includes(value) ? value : undefined;
}

/** Digest cadence: a single known value, or absent. Drop-if-unrecognized. */
function normalizeImportedDigestFrequency(value: unknown): 'off' | 'daily' | 'weekly' | undefined {
    return typeof value === 'string' && DIGEST_FREQUENCIES.includes(value)
        ? (value as 'off' | 'daily' | 'weekly')
        : undefined;
}

/**
 * Ingest routing claims: keep only the KNOWN hint kinds, and under each
 * only non-empty strings, deduped and capped. Same drop-if-unrecognized
 * posture as the rest — an unknown key in a hand-edited payload must not
 * survive into a column the resolver iterates. Returns undefined when
 * nothing survives, so the caller leaves the existing value untouched.
 */
function normalizeImportedExternalRefs(value: unknown): WorkExternalRefs | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const source = value as Record<string, unknown>;
    const out: WorkExternalRefs = {};
    let kept = 0;
    for (const kind of WORK_EXTERNAL_REF_KINDS) {
        const raw = source[kind];
        if (!Array.isArray(raw)) continue;
        const ids = Array.from(
            new Set(
                raw
                    .filter((entry): entry is string => typeof entry === 'string')
                    .map((entry) => entry.trim())
                    .filter((entry) => entry.length > 0 && entry.length <= 200),
            ),
        ).slice(0, WORK_EXTERNAL_REFS_MAX_PER_KIND);
        if (ids.length > 0) {
            out[kind] = ids;
            kept += ids.length;
        }
    }
    return kept > 0 ? out : undefined;
}

/**
 * Max length applied to imported advanced-prompt fields. Mirrors
 * `UpdateWorkAdvancedPromptsDto`'s `MAX_PROMPT_LENGTH` (2000) so an
 * imported payload can't carry a longer/un-sanitized prompt than the
 * canonical write path allows.
 */
const MAX_IMPORTED_PROMPT_LENGTH = 2000;

/**
 * Sanitize an advanced-prompt string coming from an untrusted import
 * payload, exactly as the canonical DTO write path does
 * (`UpdateWorkAdvancedPromptsDto.sanitizeAndNormalize`): trim, treat
 * empty/whitespace-only as `null`, otherwise `sanitizePrompt` (strips
 * control characters, caps length, preserves intentional newlines).
 *
 * These fields are later injected verbatim into LLM system prompts by
 * `PromptAssemblerService`. The account-import flow previously wrote
 * them straight to the DB with no sanitization, so a hostile export
 * could plant control characters / oversized content that the normal
 * API path would never accept (prompt-injection hardening). Applying
 * the same transform here keeps legitimate prompts unchanged while
 * stripping the abusive bits. (Stronger isolation — delimiting
 * user-supplied prompt segments as untrusted in the assembler — is a
 * separate, cross-file change.)
 */
function sanitizeImportedPrompt(value: string | null | undefined): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    return sanitizePrompt(trimmed, MAX_IMPORTED_PROMPT_LENGTH);
}

@Injectable()
export class AccountImportService {
    private readonly logger = new Logger(AccountImportService.name);

    constructor(
        private readonly dataSource: DataSource,
        private readonly workRepository: WorkRepository,
        private readonly workMemberRepository: WorkMemberRepository,
        private readonly workCustomDomainRepository: WorkCustomDomainRepository,
        private readonly userPluginRepository: UserPluginRepository,
        private readonly workPluginRepository: WorkPluginRepository,
        private readonly pluginRepository: PluginRepository,
        private readonly userRepository: UserRepository,
        private readonly advancedPromptsRepository: WorkAdvancedPromptsRepository,
        private readonly scheduleRepository: WorkScheduleRepository,
        private readonly gitFacade: GitFacadeService,
        /**
         * Global (`PluginsModule`). Read to refuse restoring a supplementary plugin
         * as a Work's capability provider (C-1, {@link importableActiveCapabilities}).
         * Required on purpose: an unbound registry must fail the boot, not silently
         * turn that check off.
         */
        private readonly pluginRegistry: PluginRegistryService,
        /**
         * Replays a version 2 file's Agents, Skills and Tasks once its Works are in. Trailing
         * and `@Optional()` so every positional construction keeps compiling; unbound, the
         * import reports those rows as not imported instead of dropping them unseen.
         */
        @Optional() private readonly agentsSkillsTasksImport?: AgentsSkillsTasksImportService,
        /**
         * Counts what the replay above will skip, for the preview. Trailing and `@Optional()` for
         * the same reason; unbound, the preview reads as it did before it could count them.
         */
        @Optional() private readonly importSkipCounter?: AccountImportSkipCounter,
    ) {}

    async previewImport(userId: string, payload: AccountExportPayload): Promise<ImportPreview> {
        const errors: string[] = [];

        if (!payload || typeof payload !== 'object') {
            return {
                valid: false,
                errors: ['Invalid payload: expected a JSON object'],
                version: 0,
                includesSecrets: false,
                hasMaskedSecrets: false,
                profile: { username: '', email: '' },
                workCount: 0,
                totalItemCount: 0,
                userPluginCount: 0,
                conflicts: [],
                missingPlugins: [],
            };
        }

        // Version 2 is what the export writes when it carries agents, skills or
        // tasks; apply accepts both, so the preview must too.
        if (payload.version !== 1 && payload.version !== 2) {
            return {
                valid: false,
                errors: [
                    `Unsupported export version: ${payload.version}. Only versions 1 and 2 are supported.`,
                ],
                version: payload.version || 0,
                includesSecrets: false,
                hasMaskedSecrets: false,
                profile: { username: '', email: '' },
                workCount: 0,
                totalItemCount: 0,
                userPluginCount: 0,
                conflicts: [],
                missingPlugins: [],
            };
        }

        if (!payload.data) {
            errors.push('Missing data field in payload');
        }

        if (!payload.data?.profile) {
            errors.push('Missing profile data');
        }

        if (!Array.isArray(payload.data?.works)) {
            errors.push('Missing or invalid works array');
        }

        if (!Array.isArray(payload.data?.userPlugins)) {
            errors.push('Missing or invalid userPlugins array');
        }

        // Element-shape validation. The `Array.isArray` guards above only check
        // the CONTAINERS — a null/non-object element (or a missing load-bearing
        // field) then either crashed the slug/pluginId loops below with an
        // unmapped 500 (e.g. `dir.slug` / `up.pluginId` on null), or passed
        // preview as `valid:true` and failed mid-apply. Validate each element
        // up-front so a malformed payload is a clean `valid:false` instead.
        if (
            payload.data?.profile !== undefined &&
            payload.data?.profile !== null &&
            (typeof payload.data.profile !== 'object' || Array.isArray(payload.data.profile))
        ) {
            errors.push('Invalid profile: expected an object');
        }
        if (Array.isArray(payload.data?.works)) {
            (payload.data.works as unknown[]).forEach((dir, i) => {
                if (!dir || typeof dir !== 'object') {
                    errors.push(`Invalid work at index ${i}: expected an object`);
                    return;
                }
                const w = dir as { slug?: unknown; name?: unknown; workPlugins?: unknown };
                if (typeof w.slug !== 'string' || w.slug.length === 0) {
                    errors.push(`Invalid work at index ${i}: missing or invalid slug`);
                }
                if (typeof w.name !== 'string' || w.name.length === 0) {
                    errors.push(`Invalid work at index ${i}: missing or invalid name`);
                }
                if (w.workPlugins !== undefined && w.workPlugins !== null) {
                    if (!Array.isArray(w.workPlugins)) {
                        errors.push(`Invalid work at index ${i}: workPlugins must be an array`);
                    } else {
                        (w.workPlugins as unknown[]).forEach((dp, j) => {
                            if (
                                !dp ||
                                typeof dp !== 'object' ||
                                typeof (dp as { pluginId?: unknown }).pluginId !== 'string'
                            ) {
                                errors.push(
                                    `Invalid workPlugin at work ${i}, index ${j}: missing or invalid pluginId`,
                                );
                            }
                        });
                    }
                }
            });
        }
        if (Array.isArray(payload.data?.userPlugins)) {
            (payload.data.userPlugins as unknown[]).forEach((up, i) => {
                if (
                    !up ||
                    typeof up !== 'object' ||
                    typeof (up as { pluginId?: unknown }).pluginId !== 'string'
                ) {
                    errors.push(`Invalid userPlugin at index ${i}: missing or invalid pluginId`);
                }
            });
        }

        if (errors.length > 0) {
            return {
                valid: false,
                errors,
                version: payload.version,
                includesSecrets: payload.includesSecrets || false,
                hasMaskedSecrets: false,
                profile: payload.data?.profile || { username: '', email: '' },
                workCount: 0,
                totalItemCount: 0,
                userPluginCount: 0,
                conflicts: [],
                missingPlugins: [],
            };
        }

        // Detect slug conflicts
        const conflicts: ImportConflict[] = [];
        const existingWorks = await this.workRepository.findByUser(userId);
        const slugsInUse = countSlugs(existingWorks);
        const sameNamed = payload.data.works.filter((dir) => slugsInUse.has(dir.slug));
        if (sameNamed.length > 0) {
            const user = await this.userRepository.findById(userId);
            const found = await pMap(
                sameNamed,
                (dir) => this.conflictOf(userId, user?.username ?? '', dir),
                { concurrency: FORECAST_CONCURRENCY },
            );
            conflicts.push(...found.filter((conflict) => conflict !== null));
        }

        // Check for missing plugins
        const missingPlugins: string[] = [];
        const allPluginIds = new Set<string>();

        for (const up of payload.data.userPlugins) {
            allPluginIds.add(up.pluginId);
        }
        for (const dir of payload.data.works) {
            for (const dp of dir.workPlugins || []) {
                allPluginIds.add(dp.pluginId);
            }
        }

        for (const pluginId of allPluginIds) {
            const exists = await this.pluginRepository.findByPluginId(pluginId);
            if (!exists) {
                missingPlugins.push(pluginId);
            }
        }

        const totalItemCount = payload.data.works.reduce(
            (sum, d) => sum + (d.items?.length || 0),
            0,
        );

        // Detect masked secret values in the payload
        let hasMaskedSecrets = false;
        for (const up of payload.data.userPlugins) {
            if (containsMaskedSecrets(up.secretSettings)) {
                hasMaskedSecrets = true;
                break;
            }
        }
        if (!hasMaskedSecrets) {
            for (const dir of payload.data.works) {
                for (const dp of dir.workPlugins || []) {
                    if (containsMaskedSecrets(dp.secretSettings)) {
                        hasMaskedSecrets = true;
                        break;
                    }
                }
                if (hasMaskedSecrets) break;
            }
        }

        const repositories = await this.forecastRepositories(
            userId,
            payload.data.works,
            existingWorks,
        );

        const preview: ImportPreview = {
            valid: true,
            errors: [],
            version: payload.version,
            includesSecrets: payload.includesSecrets || false,
            hasMaskedSecrets,
            profile: payload.data.profile,
            workCount: payload.data.works.length,
            totalItemCount,
            userPluginCount: payload.data.userPlugins.length,
            conflicts,
            missingPlugins,
        };
        if (repositories.toCreate.length > 0) {
            preview.repositoriesToCreate = repositories.toCreate;
        }
        if (repositories.withoutGitAccount.length > 0) {
            preview.worksWithoutGitAccount = repositories.withoutGitAccount;
        }
        const tail = readImportTail(payload);
        if (tail) {
            preview.agentCount = tail.agents.length;
            preview.skillCount = tail.skills.length;
            preview.taskCount = tail.tasks.length;
            await this.recordSkippedOnImport(userId, tail, preview);
        }
        return preview;
    }

    /**
     * Adds how many of the file's Agents and Skills the import will skip. A count that fails
     * leaves the preview as it was without it: the result still reports what was skipped.
     */
    private async recordSkippedOnImport(
        userId: string,
        tail: Required<AccountExportV2Tail>,
        preview: ImportPreview,
    ): Promise<void> {
        if (!this.importSkipCounter) {
            return;
        }
        try {
            const skipped = await this.importSkipCounter.countSkippedOnImport(userId, tail);
            preview.agentsSkipped = skipped.agents;
            preview.skillsSkipped = skipped.skills;
        } catch (error) {
            this.logger.warn(`Counting the rows an import skips failed: ${getErrorMessage(error)}`);
        }
    }

    async applyImport(
        userId: string,
        payload: AccountExportPayload,
        resolutions: ConflictResolution[],
    ): Promise<ImportResult> {
        const result: ImportResult = {
            success: true,
            worksCreated: 0,
            worksUpdated: 0,
            worksSkipped: 0,
            userPluginsImported: 0,
            errors: [],
            warnings: [],
        };

        // Security: previewImport gates the payload version + shape, but
        // applyImport could be called directly (skipping preview) and then
        // dereferenced payload.data.works/.userPlugins unguarded — a malformed
        // or unsupported-version body crashed with an unhandled 500. Mirror the
        // preview guard here so only well-formed v1/v2 envelopes proceed; reject
        // everything else with a clean failed result. v2 is accepted (its Agents,
        // Skills and Tasks are replayed once the Works are committed); only unknown
        // versions and missing works/userPlugins arrays are rejected.
        if (!payload || typeof payload !== 'object') {
            result.success = false;
            result.errors.push('Invalid payload: expected a JSON object');
            return result;
        }
        if (payload.version !== 1 && payload.version !== 2) {
            result.success = false;
            result.errors.push(
                `Unsupported export version: ${payload.version}. Only versions 1 and 2 are supported.`,
            );
            return result;
        }
        if (!Array.isArray(payload.data?.works) || !Array.isArray(payload.data?.userPlugins)) {
            result.success = false;
            result.errors.push('Invalid payload: missing works or userPlugins array');
            return result;
        }

        const user = await this.userRepository.findById(userId);
        if (!user) {
            result.success = false;
            result.errors.push('User not found');
            return result;
        }

        // Guard `resolutions` BEFORE the `.map` below — it runs outside the
        // transaction try/catch, so the controller's `body.resolutions || []`
        // passing a truthy NON-array (string/number/object) or a null element
        // used to throw a TypeError → unmapped 500. Reject a non-array cleanly
        // and skip malformed elements rather than crash.
        if (!Array.isArray(resolutions)) {
            result.success = false;
            result.errors.push('Invalid payload: resolutions must be an array');
            return result;
        }
        const resolutionMap = new Map(
            (resolutions as unknown[])
                .filter(
                    (r): r is ConflictResolution =>
                        !!r &&
                        typeof r === 'object' &&
                        typeof (r as { slug?: unknown }).slug === 'string',
                )
                .map((r) => [r.slug, r]),
        );

        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction();
        let worksCommitted = false;

        try {
            // Import the account-level profile (onboarding answers +
            // preferences) BEFORE the works, so a failure there still
            // rolls back with everything else in the same transaction.
            try {
                result.profileImported = await this.importProfile(
                    userId,
                    user,
                    payload.data?.profile,
                );
            } catch (error) {
                result.warnings.push(
                    `Failed to import profile settings: ${
                        error instanceof Error ? error.message : String(error)
                    }`,
                );
            }

            // Import works
            for (const dir of payload.data.works) {
                try {
                    await this.importWork(
                        userId,
                        user,
                        dir,
                        resolutionMap,
                        payload.includesSecrets,
                        result,
                    );
                } catch (error) {
                    result.errors.push(
                        `Failed to import work "${dir.slug}": ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
            }

            // Import user plugins
            for (const up of payload.data.userPlugins) {
                try {
                    const pluginEntity = await this.pluginRepository.findByPluginId(up.pluginId);
                    if (!pluginEntity) {
                        result.warnings.push(
                            `Plugin "${up.pluginId}" is not installed on this instance, skipping`,
                        );
                        continue;
                    }

                    const data: Partial<UserPluginEntity> & { userId: string; pluginId: string } = {
                        userId,
                        pluginId: up.pluginId,
                        pluginEntityId: pluginEntity.id,
                        enabled: up.enabled,
                        autoEnableForWorks: up.autoEnableForWorks,
                        settings: this.withoutPlatformIngressHost(
                            up.pluginId,
                            up.settings || {},
                            `plugin "${up.pluginId}"`,
                            result,
                        ),
                    };
                    if (payload.includesSecrets && up.secretSettings) {
                        // Skip masked secret values — they are placeholders, not real credentials
                        if (containsMaskedSecrets(up.secretSettings)) {
                            result.warnings.push(
                                `Plugin "${up.pluginId}" has masked secret values. Replace "${MASKED_SECRET_PREFIX}..." values with real credentials in the JSON file and re-import.`,
                            );
                        } else {
                            // The secret bag is judged too: a secret overrides the same key in
                            // settings when the deploy resolves them, so a host smuggled in here
                            // would reach the Ingress just the same.
                            data.secretSettings = this.withoutPlatformIngressHost(
                                up.pluginId,
                                up.secretSettings,
                                `the secret settings of plugin "${up.pluginId}"`,
                                result,
                            );
                        }
                    }

                    await this.userPluginRepository.upsert(data);
                    result.userPluginsImported++;
                } catch (error) {
                    result.errors.push(
                        `Failed to import user plugin "${up.pluginId}": ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
            }

            await queryRunner.commitTransaction();
            worksCommitted = true;
        } catch (error) {
            await queryRunner.rollbackTransaction();
            result.success = false;
            result.errors.push(
                `Transaction failed: ${error instanceof Error ? error.message : String(error)}`,
            );
        } finally {
            await queryRunner.release();
        }

        if (worksCommitted) {
            await this.importAgentsSkillsTasks(userId, payload, result);
        }

        return result;
    }

    /**
     * Replays a version 2 file's Agents, Skills and Tasks through the importer that owns
     * their validation. Runs after the Works transaction and never changes `success`: a
     * failure here leaves the Works part applied and reported as it was.
     */
    private async importAgentsSkillsTasks(
        userId: string,
        payload: AccountExportPayload,
        result: ImportResult,
    ): Promise<void> {
        const tail = readImportTail(payload);
        if (!tail) {
            return;
        }
        if (!this.agentsSkillsTasksImport) {
            result.warnings.push(
                'The Agents, Skills and Tasks in this file were not imported: this server cannot import them.',
            );
            return;
        }
        try {
            const summary = await this.agentsSkillsTasksImport.importTail(
                userId,
                tail,
                DEFAULT_TAIL_IMPORT_OPTIONS,
            );
            recordTailSummary(result, summary);
        } catch (error) {
            const message = getErrorMessage(error);
            this.logger.warn(
                `Agents, Skills and Tasks import failed for user ${userId}: ${message}`,
            );
            result.warnings.push(
                `Importing the Agents, Skills and Tasks of this file stopped: ${message}`,
            );
        }
    }

    /**
     * Apply the account-level profile from an imported payload: the
     * onboarding "What do you do" answers and the account preferences.
     *
     * Posture (identical to every other imported field): the payload is
     * attacker-editable JSON, so enum values are DROP-if-unrecognized
     * rather than default-if-unrecognized, arrays only apply when they
     * really are arrays, and an absent field leaves the importing
     * account's own value untouched. Identity columns (`username`,
     * `email`, `avatar`) are deliberately NOT applied — they identify the
     * importing account, not the exporting one.
     *
     * The onboarding answers are deep-merged into the existing wizard
     * state so importing a profile never wipes the importer's own AI /
     * storage / deploy choices or step progress.
     *
     * Returns true when at least one column was written.
     */
    private async importProfile(userId: string, user: any, profile: unknown): Promise<boolean> {
        if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
            return false;
        }
        const source = profile as {
            onboarding?: unknown;
            preferences?: unknown;
        };
        const update: Partial<User> = {};

        const onboarding =
            source.onboarding && typeof source.onboarding === 'object'
                ? (source.onboarding as { roles?: unknown; teamSize?: unknown })
                : null;
        if (onboarding) {
            const roles = normalizeImportedRoles(onboarding.roles);
            const teamSize = normalizeImportedTeamSize(onboarding.teamSize);
            if (roles !== undefined || teamSize !== undefined) {
                const current: OnboardingWizardStateV2 =
                    user.onboardingState && typeof user.onboardingState === 'object'
                        ? (user.onboardingState as OnboardingWizardStateV2)
                        : ONBOARDING_DEFAULT_STATE;
                update.onboardingState = {
                    ...current,
                    profile: {
                        ...(current.profile ?? {}),
                        ...(roles !== undefined ? { roles } : {}),
                        ...(teamSize !== undefined ? { teamSize } : {}),
                    },
                };
            }
        }

        const preferences =
            source.preferences && typeof source.preferences === 'object'
                ? (source.preferences as Record<string, unknown>)
                : null;
        if (preferences) {
            const digestFrequency = normalizeImportedDigestFrequency(preferences.digestFrequency);
            if (digestFrequency !== undefined) {
                update.digestFrequency = digestFrequency;
            }
            // Explicit booleans only — a deliberate `false` (an opt-out) is
            // exactly the value that has to survive the round-trip, so these
            // can never be written through a truthiness check.
            if (typeof preferences.emailAgentAlerts === 'boolean') {
                update.emailAgentAlerts = preferences.emailAgentAlerts;
            }
            if (typeof preferences.emailTaskNotifications === 'boolean') {
                update.emailTaskNotifications = preferences.emailTaskNotifications;
            }
            if (typeof preferences.emailBudgetAlerts === 'boolean') {
                update.emailBudgetAlerts = preferences.emailBudgetAlerts;
            }
            // RATCHET — the research opt-out is the one preference an import
            // may only ever STRENGTHEN.
            //
            // The payload is attacker-editable JSON and an import is commonly
            // somebody ELSE's export. Applying it symmetrically means a
            // `userResearchOptOut: false` in the file silently turns OFF the
            // importing account's privacy opt-out — a consent decision
            // reversed by a data-transfer action nobody framed as a privacy
            // change. Round-tripping your own export still works: the value
            // either matches (no-op) or is `true` (applied).
            //
            // Opting back IN stays possible, but only through the preference
            // surface itself, where it is an explicit act.
            if (preferences.userResearchOptOut === true) {
                update.userResearchOptOut = true;
            }
        }

        if (Object.keys(update).length === 0) {
            return false;
        }
        await this.userRepository.update(userId, update);
        return true;
    }

    private async importWork(
        userId: string,
        user: any,
        dir: ExportedWork,
        resolutionMap: Map<string, ConflictResolution>,
        includesSecrets: boolean,
        result: ImportResult,
    ): Promise<void> {
        let slug = dir.slug;
        const fileOwner = fileOwnerOf(dir, user.username);
        const earlier = await this.findEarlierWork(userId, user.username, dir);
        const existing = earlier.work;

        // APW-01 T41 (FR-54, lane aw-safety 2026-10-26) — an import never creates an App Work and
        // never converts one: an entry that claims `kind: 'app'` creates nothing, and an existing
        // App Work is never overwritten by an archive (its kind, its deploy provider and its
        // runtime choice are the App's own). Either way the entry is reported as skipped, and no
        // other entry's import changes.
        if (claimsAppWorkKind(dir.kind) || (existing && isAppWorkKind(existing.kind))) {
            result.worksSkipped++;
            result.warnings.push(
                `${APP_KIND_NOT_IMPORTABLE}: "${dir.slug}" was skipped — an import neither creates ` +
                    'nor changes an App Work.',
            );
            return;
        }

        if (existing) {
            const resolution = resolutionMap.get(dir.slug);
            if (!resolution || resolution.strategy === 'skip') {
                result.worksSkipped++;
                return;
            }

            if (resolution.strategy === 'rename') {
                const newSlug = await this.renamedSlug(userId, dir.slug, resolution, result);
                if (newSlug === null) {
                    return;
                }
                slug = newSlug;
            }

            if (resolution.strategy === 'overwrite' && earlier.others.length > 0) {
                result.worksSkipped++;
                result.warnings.push(ambiguousEarlierWorkWarning(dir.slug, earlier));
                return;
            }

            if (resolution.strategy === 'overwrite') {
                // Update existing work
                const updateData: Partial<Work> = {
                    name: dir.name,
                    description: dir.description,
                    gitProvider: dir.gitProvider,
                    deployProvider: dir.deployProvider,
                    readmeConfig: dir.readmeConfig,
                    domainType: dir.domainType,
                    repoVisibility: dir.repoVisibility,
                    scheduledUpdatesEnabled: dir.scheduledUpdatesEnabled,
                    scheduledCadence: dir.scheduledCadence as any,
                    communityPrEnabled: dir.communityPrEnabled,
                    communityPrAutoClose: dir.communityPrAutoClose,
                    comparisonsEnabled: dir.comparisonsEnabled,
                };
                // `kind` is user-supplied JSON — only apply a value that
                // normalizes to a known kind; never let a bogus payload
                // corrupt the column. Absent (pre-kind export) → keep as-is.
                const importedKind = normalizeImportedWorkKind(dir.kind);
                if (importedKind) {
                    updateData.kind = importedKind;
                }
                // Preserve an explicit toggle (notably `false`); absent in
                // old payloads → leave the existing work's setting alone.
                if (typeof dir.providerRepositoryEnabled === 'boolean') {
                    updateData.providerRepositoryEnabled = dir.providerRepositoryEnabled;
                }
                // App Launcher exposure (APW-11): an explicit boolean, or an
                // explicit null (= kind default) that must overwrite an
                // explicit choice. Absent → leave alone; anything else → drop.
                if (isImportableLauncherExposure(dir.appLauncherExposed)) {
                    updateData.appLauncherExposed = dir.appLauncherExposed;
                }
                if (
                    typeof dir.taskIsolation === 'string' &&
                    ['off', 'worktree'].includes(dir.taskIsolation)
                ) {
                    updateData.taskIsolation = dir.taskIsolation;
                }
                if (
                    typeof dir.taskIsolationTargetRepo === 'string' &&
                    // APW-08 T11 — `website` is what an App Work carries; additive.
                    ['work-output', 'data', 'provider', 'website'].includes(
                        dir.taskIsolationTargetRepo,
                    )
                ) {
                    updateData.taskIsolationTargetRepo = dir.taskIsolationTargetRepo;
                }
                if (
                    typeof dir.taskBranchCleanup === 'string' &&
                    ['on-merge', 'manual'].includes(dir.taskBranchCleanup)
                ) {
                    updateData.taskBranchCleanup = dir.taskBranchCleanup;
                }
                if (
                    dir.taskIsolationBaseBranch === null ||
                    (typeof dir.taskIsolationBaseBranch === 'string' &&
                        dir.taskIsolationBaseBranch.length <= 128)
                ) {
                    // null = 'use repo default' and must overwrite a custom base.
                    updateData.taskIsolationBaseBranch = dir.taskIsolationBaseBranch;
                }
                // Memory recall toggle — preserve an explicit boolean
                // (notably `false`); absent in old payloads → keep the
                // existing work's setting.
                if (typeof dir.memoryRecallEnabled === 'boolean') {
                    updateData.memoryRecallEnabled = dir.memoryRecallEnabled;
                }
                // Ingest routing claims — sanitized to known kinds only;
                // absent/empty leaves the existing Work's claims alone.
                const importedExternalRefs = normalizeImportedExternalRefs(dir.externalRefs);
                if (importedExternalRefs) {
                    updateData.externalRefs = importedExternalRefs;
                }
                // Quality-gate fields: arrays only ever import as arrays;
                // enum/int values are drop-if-unrecognized (see the
                // normalizeImported* helpers above). Absent → existing
                // Work's settings untouched.
                if (Array.isArray(dir.checkDefaults)) {
                    updateData.checkDefaults = dir.checkDefaults;
                }
                const importedChecksPolicy = normalizeImportedChecksPolicy(dir.checksPolicy);
                if (importedChecksPolicy) {
                    updateData.checksPolicy = importedChecksPolicy;
                }
                const importedMaxGateAttempts = normalizeImportedMaxGateAttempts(
                    dir.maxGateAttempts,
                );
                if (importedMaxGateAttempts !== undefined) {
                    updateData.maxGateAttempts = importedMaxGateAttempts;
                }
                await this.workRepository.update(existing.id, updateData);

                await this.importWorkRelations(existing.id, userId, dir, includesSecrets, result);
                const importedFromOwner = await this.workRepository.findImportedFromOwner(
                    existing.id,
                );
                await this.importWorkRepoData(existing, dir, user, result, {
                    mayCreateRepository: awaitsImportedContent(existing, importedFromOwner),
                    importedFromOwner,
                });
                result.worksUpdated++;
                return;
            }
        }

        // The person's Work of this short name has another owner than the one in the file. It is
        // left alone, and what the person chose for the short name counts all the same.
        let choice: ConflictResolution | undefined;
        const isOnlySameNamed = !existing && earlier.sameNamed !== null;
        if (isOnlySameNamed) {
            choice = resolutionMap.get(dir.slug);
        }
        if (choice?.strategy === 'skip') {
            result.worksSkipped++;
            return;
        }
        if (choice?.strategy === 'rename') {
            const newSlug = await this.renamedSlug(userId, dir.slug, choice, result);
            if (newSlug === null) {
                return;
            }
            slug = newSlug;
        }

        // A renamed Work was checked above; a new one keeps the file's slug, which names its
        // repositories.
        const keepsFileSlug = !existing && slug === dir.slug;
        if (keepsFileSlug && !isImportableWorkSlug(slug)) {
            result.worksSkipped++;
            result.warnings.push(unusableWorkSlugWarning(dir.name, slug));
            return;
        }

        // Create new work
        const createData: Partial<Work> = {
            name: dir.name,
            slug,
            description: dir.description,
            owner: fileOwner,
            userId,
            gitProvider: dir.gitProvider,
            deployProvider: dir.deployProvider,
            readmeConfig: dir.readmeConfig,
            domainType: dir.domainType,
            repoVisibility: dir.repoVisibility,
            scheduledUpdatesEnabled: dir.scheduledUpdatesEnabled,
            scheduledCadence: dir.scheduledCadence as any,
            communityPrEnabled: dir.communityPrEnabled,
            communityPrAutoClose: dir.communityPrAutoClose,
            comparisonsEnabled: dir.comparisonsEnabled,
        };
        // Same normalization rules as the overwrite path above.
        const importedKind = normalizeImportedWorkKind(dir.kind);
        if (importedKind) {
            createData.kind = importedKind;
        }
        if (typeof dir.providerRepositoryEnabled === 'boolean') {
            createData.providerRepositoryEnabled = dir.providerRepositoryEnabled;
        }
        if (isImportableLauncherExposure(dir.appLauncherExposed)) {
            createData.appLauncherExposed = dir.appLauncherExposed;
        }
        if (
            typeof dir.taskIsolation === 'string' &&
            ['off', 'worktree'].includes(dir.taskIsolation)
        ) {
            createData.taskIsolation = dir.taskIsolation;
        }
        if (
            typeof dir.taskIsolationTargetRepo === 'string' &&
            // APW-08 T11 — `website` is what an App Work carries; additive.
            ['work-output', 'data', 'provider', 'website'].includes(dir.taskIsolationTargetRepo)
        ) {
            createData.taskIsolationTargetRepo = dir.taskIsolationTargetRepo;
        }
        if (
            typeof dir.taskBranchCleanup === 'string' &&
            ['on-merge', 'manual'].includes(dir.taskBranchCleanup)
        ) {
            createData.taskBranchCleanup = dir.taskBranchCleanup;
        }
        if (typeof dir.memoryRecallEnabled === 'boolean') {
            createData.memoryRecallEnabled = dir.memoryRecallEnabled;
        }
        const importedExternalRefs = normalizeImportedExternalRefs(dir.externalRefs);
        if (importedExternalRefs) {
            createData.externalRefs = importedExternalRefs;
        }
        if (
            typeof dir.taskIsolationBaseBranch === 'string' &&
            dir.taskIsolationBaseBranch.length <= 128
        ) {
            createData.taskIsolationBaseBranch = dir.taskIsolationBaseBranch;
        }
        if (Array.isArray(dir.checkDefaults)) {
            createData.checkDefaults = dir.checkDefaults;
        }
        const importedChecksPolicy = normalizeImportedChecksPolicy(dir.checksPolicy);
        if (importedChecksPolicy) {
            createData.checksPolicy = importedChecksPolicy;
        }
        const importedMaxGateAttempts = normalizeImportedMaxGateAttempts(dir.maxGateAttempts);
        if (importedMaxGateAttempts !== undefined) {
            createData.maxGateAttempts = importedMaxGateAttempts;
        }
        let importedFromOwner: string | null = null;
        if (hasRepositoryContent(dir)) {
            importedFromOwner = fileOwner;
            createData.importedFromOwner = importedFromOwner;
        }
        const newDir = await this.workRepository.create(createData, user);

        await this.importWorkRelations(newDir.id, userId, dir, includesSecrets, result);
        await this.importWorkRepoData(newDir, dir, user, result, {
            mayCreateRepository: true,
            importedFromOwner,
        });
        result.worksCreated++;
    }

    /**
     * The new short name "Import with new slug" gives the Work of the file, or `null` when it
     * cannot have it: the Work is then left out, with the reason in `result.errors`.
     */
    private async renamedSlug(
        userId: string,
        fileSlug: string,
        resolution: ConflictResolution,
        result: ImportResult,
    ): Promise<string | null> {
        const slug = resolution.newSlug || `${fileSlug}-imported`;
        // Security: `newSlug` comes straight from the request body and
        // flows into the created work's `slug`, which is later used to
        // build the `${slug}-data` git clone directory name in
        // importWorkRepoData. Reject anything outside the canonical slug
        // charset so a value like `../../../injected` can't escape the
        // repo namespace (path traversal). Legitimate renames always use
        // a canonical slug, so this is a no-op for valid input.
        if (!SLUG_PATTERN.test(slug)) {
            result.errors.push(`Cannot rename "${fileSlug}" to "${slug}" - invalid slug`);
            result.worksSkipped++;
            return null;
        }
        // Check the new slug doesn't conflict either
        const isTaken = await this.workRepository.existsByUserAndSlug(userId, slug);
        if (isTaken) {
            result.errors.push(`Cannot rename "${fileSlug}" to "${slug}" - slug already exists`);
            result.worksSkipped++;
            return null;
        }
        return slug;
    }

    /**
     * What the preview says about an entry whose short name the person already uses. It asks the
     * question the import asks, so the choice made here is the one that is carried out.
     */
    private async conflictOf(
        userId: string,
        username: string,
        dir: ExportedWork,
    ): Promise<ImportConflict | null> {
        const earlier = await this.findEarlierWork(userId, username, dir);
        const shown = earlier.work ?? earlier.sameNamed;
        if (shown === null) {
            return null;
        }
        const conflict: ImportConflict = {
            slug: dir.slug,
            existingName: shown.name,
            incomingName: dir.name,
        };
        if (earlier.work === null) {
            conflict.notOverwritable = 'other-owner';
        } else if (earlier.others.length > 0) {
            conflict.notOverwritable = 'several-works';
        }
        return conflict;
    }

    /**
     * The person's Work this entry of the file stands for, asked by the preview and by the import
     * alike. First the Work of the file's owner and short name, else the one an earlier import
     * made from that owner and moved to the Git login it created the data repository under, else
     * a Work that stores no owner, such as one built from an Idea: its owner is the person.
     * `others` holds any further Work such an import made, which leaves the choice open.
     * `sameNamed` is a Work that only shares the short name: never overwritten, never merged.
     */
    private async findEarlierWork(
        userId: string,
        username: string,
        dir: ExportedWork,
    ): Promise<EarlierWork> {
        const { slug } = dir;
        const fileOwner = fileOwnerOf(dir, username);
        const byOwner = await this.workRepository.findByOwnerAndSlug({
            userId,
            owner: fileOwner,
            slug,
        });
        if (byOwner) {
            return { work: byOwner, others: [], sameNamed: null };
        }
        const [moved = null, ...others] = await this.workRepository.findMovedByImport({
            userId,
            importedFromOwner: fileOwner,
            slug,
        });
        if (moved) {
            return { work: moved, others, sameNamed: null };
        }
        const sameNamed = await this.workRepository.findAllByUserAndSlug(userId, slug);
        const [firstSameNamed = null] = sameNamed;
        const isOwnEntry = fileOwner === username;
        if (!isOwnEntry) {
            return { work: null, others: [], sameNamed: firstSameNamed };
        }
        const [withoutOwner = null, ...further] = sameNamed.filter((work) => !work.owner);
        return { work: withoutOwner, others: further, sameNamed: firstSameNamed };
    }

    private async importWorkRelations(
        workId: string,
        userId: string,
        dir: ExportedWork,
        includesSecrets: boolean,
        result: ImportResult,
    ): Promise<void> {
        // Import members
        for (const member of dir.members || []) {
            try {
                const memberUser = await this.userRepository.findById(member.userId);
                if (!memberUser) {
                    result.warnings.push(
                        `Member user "${member.userId}" not found on this instance, skipping`,
                    );
                    continue;
                }
                const exists = await this.workMemberRepository.isMember(workId, member.userId);
                if (!exists) {
                    await this.workMemberRepository.addMember(
                        workId,
                        member.userId,
                        member.role as any,
                    );
                }
            } catch (error) {
                result.warnings.push(
                    `Failed to import member for work: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        }

        // Import custom domains
        const platformRoots = config.everWorks.platformRootDomains();
        for (const cd of dir.customDomains || []) {
            // Security: the payload is the member's own file, and a stored row reaches the shared
            // cluster's Ingress on the next deploy. A name under a platform root domain is refused
            // here exactly as "Add custom domain" refuses it (PLATFORM_DOMAIN_NOT_ALLOWED), so an
            // import cannot be used to get around that check. An existing row is left as it is.
            const platformRoot = matchPlatformRootDomain(cd?.domain, platformRoots);
            if (platformRoot !== null) {
                result.warnings.push(
                    `Skipped custom domain "${cd.domain}": ${platformDomainRefusalMessage(platformRoot)}`,
                );
                continue;
            }
            try {
                const existingDomain = await this.workCustomDomainRepository.findOne(
                    workId,
                    cd.domain,
                );
                if (!existingDomain) {
                    await this.workCustomDomainRepository.addDomain(workId, cd.domain, cd.provider);
                }
            } catch (error) {
                result.warnings.push(
                    `Failed to import custom domain "${cd.domain}": ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        }

        // Import advanced prompts
        if (dir.advancedPrompts && Object.keys(dir.advancedPrompts).length > 0) {
            try {
                // Security: sanitize each imported prompt the same way the
                // canonical DTO write path does (strip control chars, cap at
                // 2000, empty→null) before it is stored and later injected
                // verbatim into LLM system prompts. Prevents an untrusted
                // export from smuggling oversized/control-char prompt-injection
                // payloads past the validation the normal API enforces.
                await this.advancedPromptsRepository.createOrUpdate(workId, {
                    relevanceAssessment: sanitizeImportedPrompt(
                        dir.advancedPrompts.relevanceAssessment,
                    ),
                    itemGeneration: sanitizeImportedPrompt(dir.advancedPrompts.itemGeneration),
                    itemExtraction: sanitizeImportedPrompt(dir.advancedPrompts.itemExtraction),
                    searchQuery: sanitizeImportedPrompt(dir.advancedPrompts.searchQuery),
                    categorization: sanitizeImportedPrompt(dir.advancedPrompts.categorization),
                    deduplication: sanitizeImportedPrompt(dir.advancedPrompts.deduplication),
                    sourceValidation: sanitizeImportedPrompt(dir.advancedPrompts.sourceValidation),
                });
            } catch (error) {
                result.warnings.push(
                    `Failed to import advanced prompts for work "${dir.slug}": ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        }

        // Import schedule
        if (dir.schedule) {
            try {
                await this.scheduleRepository.upsert(workId, {
                    userId,
                    cadence: dir.schedule.cadence as any,
                    status: dir.schedule.status as any,
                    billingMode: dir.schedule.billingMode as any,
                    alwaysCreatePullRequest: dir.schedule.alwaysCreatePullRequest,
                    maxFailureBeforePause: dir.schedule.maxFailureBeforePause,
                    providerOverrides: dir.schedule.providerOverrides || null,
                });
            } catch (error) {
                result.warnings.push(
                    `Failed to import schedule for work "${dir.slug}": ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        }

        // Import work plugins
        for (const dp of dir.workPlugins || []) {
            try {
                const pluginEntity = await this.pluginRepository.findByPluginId(dp.pluginId);
                if (!pluginEntity) {
                    result.warnings.push(
                        `Plugin "${dp.pluginId}" is not installed on this instance, skipping`,
                    );
                    continue;
                }

                // Determine secret settings: skip masked values, use real values only
                let secretSettings: Record<string, unknown> = {};
                if (includesSecrets && dp.secretSettings) {
                    if (containsMaskedSecrets(dp.secretSettings)) {
                        result.warnings.push(
                            `Work plugin "${dp.pluginId}" has masked secret values. Replace "${MASKED_SECRET_PREFIX}..." values with real credentials in the JSON file and re-import.`,
                        );
                    } else {
                        // Judged like `settings` below: a secret overrides the same key there.
                        secretSettings = this.withoutPlatformIngressHost(
                            dp.pluginId,
                            dp.secretSettings,
                            `the secret settings of work plugin "${dp.pluginId}" of work "${dir.slug}"`,
                            result,
                        );
                    }
                }

                await this.workPluginRepository.upsert({
                    workId,
                    pluginId: dp.pluginId,
                    pluginEntityId: pluginEntity.id,
                    enabled: dp.enabled,
                    activeCapabilities: await this.importableActiveCapabilities(
                        dp,
                        dir.slug,
                        result,
                    ),
                    settings: this.withoutPlatformIngressHost(
                        dp.pluginId,
                        dp.settings || {},
                        `work plugin "${dp.pluginId}" of work "${dir.slug}"`,
                        result,
                    ),
                    secretSettings,
                    priority: dp.priority,
                });
            } catch (error) {
                result.warnings.push(
                    `Failed to import work plugin "${dp.pluginId}": ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        }
    }

    /**
     * Security: the imported plugin settings, without a k8s `ingressHost` under a platform root
     * domain. The payload is the member's own file, and the settings are written as they are, so
     * the save-time refusal (`k8s-ingress-host.rule.ts`) is applied here too. The host is dropped
     * with a warning and every other setting is kept.
     *
     * Applied to BOTH bags, `settings` and `secretSettings`: when the deploy resolves a plugin's
     * settings with secrets, a secret overrides the same key in `settings`
     * (`PluginSettingsService.getResolvedSettings`), so an `ingressHost` in the secret bag would
     * reach the Ingress as well. The secret bag is not otherwise filtered by the schema, because
     * the platform itself stores secrets under keys the schema need not mark `x-secret` (the
     * `secretKeys` option, a plugin's `context.updateSettings({ secretSettings })`), and such a
     * filter could drop a real credential.
     */
    private withoutPlatformIngressHost(
        pluginId: string,
        settings: Record<string, unknown>,
        label: string,
        result: ImportResult,
    ): Record<string, unknown> {
        const root = refusedK8sIngressHostRoot(pluginId, settings);
        if (root === null) return settings;

        const { [K8S_INGRESS_HOST_SETTING]: dropped, ...kept } = settings;
        result.warnings.push(
            `Dropped the ingressHost ${JSON.stringify(dropped)} from ${label}: ${platformIngressHostRefusalMessage(root)}`,
        );
        return kept;
    }

    /**
     * The active capabilities an exported Work plugin may be restored with (C-1, Ever
     * Works #18).
     *
     * `setActiveCapability` and `enablePluginForWork` refuse to record a SUPPLEMENTARY
     * plugin (notion-extractor, pdf-extractor, officecli-extractor) as a Work's capability
     * provider (`PluginOperationsService.refuseSupplementaryProvider`): the facade runs
     * such a plugin for the URLs it claims on top of the Work's provider, never as it, and
     * `findActiveByCapability` could answer it ahead of the real one. Import used to write
     * an export's `activeCapabilities` straight into the repository, past that rule.
     *
     * Owner decision B5 (refuse such an export, or accept it) is open; this is the safe
     * additive reading, "B5 default: drop with warning". The plugin row is still restored
     * — enabled state, settings, priority — but without the capability binding, and the
     * import report says so. The same happens, fail closed, when this instance cannot
     * load the plugin to check: `supplementary` may be declared in the plugin class only,
     * so a plugin that is not registered here, or fails to load, cannot be cleared. The
     * load is the one the facades use to pick a provider (`loadRegisteredPlugins`): it
     * waits for a first load another caller started and leaves out an entry whose
     * `onLoad` failed, so an unusable plugin is not restored as a provider either.
     *
     * A malformed field (not an array of names) restores no binding, with a warning,
     * rather than failing the whole plugin row. A capability the plugin does not declare
     * is dropped with a warning too, as `setActiveCapability` refuses it.
     */
    private async importableActiveCapabilities(
        dp: ExportedWorkPlugin,
        workSlug: string,
        result: ImportResult,
    ): Promise<string[]> {
        const exported: unknown =
            dp.activeCapabilities ?? (dp.activeCapability ? [dp.activeCapability] : []);
        if (!Array.isArray(exported)) {
            result.warnings.push(
                `Work plugin "${dp.pluginId}" on work "${workSlug}" was imported without active capabilities: its "activeCapabilities" field is not a list of capability names.`,
            );
            return [];
        }
        const requested = exported.filter(
            (capability): capability is string =>
                typeof capability === 'string' && capability.length > 0,
        );
        if (requested.length === 0) {
            return [];
        }
        const named = requested.map((capability) => `"${capability}"`).join(', ');

        const registered = this.pluginRegistry.get(dp.pluginId);
        const usable = registered ? await loadRegisteredPlugins([registered]) : [];
        if (!registered || usable.length === 0) {
            result.warnings.push(
                `Work plugin "${dp.pluginId}" on work "${workSlug}" was imported without its active capabilities (${named}): this instance could not load the plugin to check that it may be a capability provider. Choose the provider again in the Work's settings.`,
            );
            return [];
        }
        if (registered.manifest.supplementary) {
            result.warnings.push(
                `Work plugin "${dp.pluginId}" on work "${workSlug}" is a supplementary plugin, so it was not restored as the Work's active provider for ${named}. It still runs for the URLs it handles, alongside the Work's own provider.`,
            );
            return [];
        }
        // `setActiveCapability` also refuses a capability the plugin does not declare
        // (an export from before the plugin dropped one, or a tampered file); so does this.
        const declared = new Set<string>(registered.manifest.capabilities ?? []);
        const undeclared = requested.filter((capability) => !declared.has(capability));
        if (undeclared.length > 0) {
            result.warnings.push(
                `Work plugin "${dp.pluginId}" on work "${workSlug}" was imported without the active capabilities ${undeclared.map((capability) => `"${capability}"`).join(', ')}: the plugin does not declare them.`,
            );
        }
        return requested.filter((capability) => declared.has(capability));
    }

    /**
     * The clone the import writes a Work's content into, or why there is none: that content stays
     * out, with the reason in `result.warnings`, or its data repository does not exist, the normal
     * case of a move to a new account, and is to be created.
     * Only a Work this import made, or one whose imported content never arrived, gets one: a Work
     * in use whose repository answers "not found", for example a private one the connected login
     * may not see, keeps its owner and its record.
     * Any other clone failure throws, as before.
     */
    private async openDataRepository(
        content: ContentImport,
        owner: string,
        repo: string,
        mayCreateRepository: boolean,
    ): Promise<OpenedRepository> {
        const { work, dir, user, committer, gitOptions, result } = content;
        try {
            const clone = await this.gitFacade.cloneOrPull({ owner, repo, committer }, gitOptions);
            return { state: 'open', clone };
        } catch (error) {
            if (error instanceof NoGitCredentialsError) {
                leaveContentOut(result, work.slug || dir.slug, CONNECT_GIT_PROVIDER);
                return { state: 'left out' };
            }
            if (!mayCreateRepository) {
                throw error;
            }
            const isAbsent = await this.isAbsentDataRepository(
                error,
                work,
                owner,
                repo,
                gitOptions,
            );
            if (!isAbsent) {
                throw error;
            }
        }
        const slug = work.slug || dir.slug;
        const isNameShared = await this.hasOtherWorkOfName(work.userId || user.id, slug);
        if (isNameShared) {
            leaveContentOut(result, slug, sharedNameReason(slug));
            return { state: 'left out' };
        }
        return { state: 'absent' };
    }

    /**
     * Two Works of one person with one short name would both resolve to the repository it
     * creates, and moving the second to the new login would give it the owner and short name of
     * the first.
     */
    private async hasOtherWorkOfName(userId: string, slug: string): Promise<boolean> {
        const count = await this.workRepository.countByUserAndSlug(userId, slug);
        return count > 1;
    }

    /**
     * Only a clone answered "not found", which the provider confirms, counts: an error that
     * says anything else, or a check that fails, keeps the import's earlier path. A Work on
     * Ever Works Git storage never gets a repository from here.
     */
    private async isAbsentDataRepository(
        error: unknown,
        work: any,
        owner: string,
        repo: string,
        gitOptions: { userId: string; providerId: string },
    ): Promise<boolean> {
        if (work.storageProvider === EVER_WORKS_GIT_STORAGE) {
            return false;
        }
        if (!isRepositoryNotFoundError(error)) {
            return false;
        }
        const presence = await this.dataRepositoryPresence(owner, repo, gitOptions);
        return presence === 'absent';
    }

    /**
     * Whether `owner/repo` exists, as the import asks before it creates a data repository and as
     * its check asks to say so beforehand: one call, so the two can differ only when the
     * repository changes in between.
     */
    private async dataRepositoryPresence(
        owner: string,
        repo: string,
        gitOptions: { userId: string; providerId: string },
    ): Promise<DataRepositoryPresence> {
        try {
            const exists = await this.gitFacade.repositoryExists(owner, repo, gitOptions);
            if (exists) {
                return 'present';
            }
            return 'absent';
        } catch (error) {
            if (error instanceof NoGitCredentialsError) {
                return 'no-git-account';
            }
            this.logger.warn(
                `Could not confirm whether ${owner}/${repo} exists: ${getErrorMessage(error)}`,
            );
            return 'unknown';
        }
    }

    /**
     * The data repositories applying `works` will create, and the Works whose content stays out
     * for lack of a Git account. It follows the import Work by Work: the Work it makes under a
     * short name no other Work has, the Work "Overwrite" finds when an earlier import left its
     * content out, and the Work "Import with new slug" makes. A check that fails leaves its Work
     * out of the count and never stops the preview.
     */
    private async forecastRepositories(
        userId: string,
        works: ExportedWork[],
        existingWorks: Work[],
    ): Promise<RepositoryForecast> {
        const forecast: RepositoryForecast = { toCreate: [], withoutGitAccount: [] };
        try {
            const user = await this.userRepository.findById(userId);
            const slugsInUse = countSlugs(existingWorks);
            // The import leaves a new Work with such a slug out.
            const isLeftOut = (dir: ExportedWork) =>
                !slugsInUse.has(dir.slug) && !isImportableWorkSlug(dir.slug);
            const withContent = works.filter((dir) => hasRepositoryContent(dir) && !isLeftOut(dir));
            const logins = await this.gitLogins(userId, withContent);
            for (const dir of withContent) {
                if (logins.withoutAccount.has(String(dir.gitProvider))) {
                    forecast.withoutGitAccount.push(dir.slug);
                }
            }
            const candidates = await this.repositoryCandidates(
                userId,
                user?.username ?? '',
                withContent.filter((dir) => logins.byProvider.has(String(dir.gitProvider))),
                existingWorks,
            );
            const answers = await pMap(
                candidates,
                (candidate) => this.forecastRepository(userId, candidate, logins),
                { concurrency: FORECAST_CONCURRENCY },
            );
            forecast.toCreate = answers.filter((answer) => answer !== null);
        } catch (error) {
            this.logger.warn(
                `Could not tell which repositories the import creates: ${getErrorMessage(error)}`,
            );
        }
        return forecast;
    }

    /** The connected Git login for each provider of `works`, read once per provider. */
    private async gitLogins(userId: string, works: ExportedWork[]): Promise<GitLogins> {
        const logins: GitLogins = { byProvider: new Map(), withoutAccount: new Set() };
        const providers = new Set(works.map((dir) => dir.gitProvider));
        for (const providerId of providers) {
            const key = String(providerId);
            try {
                const gitUser = await this.gitFacade.getUser({ userId, providerId });
                logins.byProvider.set(key, gitUser.login);
            } catch (error) {
                if (error instanceof NoGitCredentialsError) {
                    logins.withoutAccount.add(key);
                    continue;
                }
                this.logger.warn(
                    `Could not read the Git login for ${key}: ${getErrorMessage(error)}`,
                );
            }
        }
        return logins;
    }

    /** In file order, every Work for which the import could create a data repository. */
    private async repositoryCandidates(
        userId: string,
        username: string,
        works: ExportedWork[],
        existingWorks: Work[],
    ): Promise<RepositoryCandidate[]> {
        const slugCounts = countSlugs(existingWorks);
        const madeInFile = new Set<string>();
        const candidates: RepositoryCandidate[] = [];
        for (const dir of works) {
            const fileOwner = fileOwnerOf(dir, username);
            const isInUse = slugCounts.has(dir.slug);
            if (!isInUse) {
                const isMadeEarlierInFile = madeInFile.has(dir.slug);
                madeInFile.add(dir.slug);
                if (!isMadeEarlierInFile) {
                    candidates.push({ dir, workSlug: dir.slug, owner: fileOwner });
                }
                continue;
            }
            const overwritten = await this.overwriteCandidate(userId, username, dir, slugCounts);
            if (overwritten) {
                candidates.push(overwritten);
            }
            const renamedSlug = `${dir.slug}-imported`;
            const canRename = SLUG_PATTERN.test(renamedSlug) && !slugCounts.has(renamedSlug);
            if (canRename) {
                candidates.push({
                    dir,
                    workSlug: renamedSlug,
                    owner: fileOwner,
                    onStrategy: 'rename',
                });
            }
        }
        return candidates;
    }

    /** The Work "Overwrite" lands in, when the import would create its data repository. */
    private async overwriteCandidate(
        userId: string,
        username: string,
        dir: ExportedWork,
        slugCounts: Map<string, number>,
    ): Promise<RepositoryCandidate | null> {
        const earlier = await this.findEarlierWork(userId, username, dir);
        const work = earlier.work;
        const hasOthers = earlier.others.length > 0;
        if (work === null || hasOthers) {
            return null;
        }
        const isOnPlatformStorage = work.storageProvider === EVER_WORKS_GIT_STORAGE;
        const isNameShared = (slugCounts.get(dir.slug) ?? 0) > 1;
        if (isOnPlatformStorage || isNameShared) {
            return null;
        }
        const importedFromOwner = await this.workRepository.findImportedFromOwner(work.id);
        if (!awaitsImportedContent(work, importedFromOwner)) {
            return null;
        }
        return {
            dir,
            workSlug: work.slug,
            owner: work.getRepoOwner?.() || work.owner,
            onStrategy: 'overwrite',
            isOrganization: work.organization,
        };
    }

    /**
     * The repository the import would create for `candidate`, under the account it would use. The
     * import leaves a name already taken in that account as it is, so the count leaves it out too.
     */
    private async forecastRepository(
        userId: string,
        candidate: RepositoryCandidate,
        logins: GitLogins,
    ): Promise<ImportRepositoryToCreate | null> {
        const providerId = candidate.dir.gitProvider;
        const login = logins.byProvider.get(String(providerId));
        const repo = `${candidate.workSlug}-data`;
        const gitOptions = { userId, providerId };
        const presence = await this.dataRepositoryPresence(candidate.owner, repo, gitOptions);
        const isAbsent = presence === 'absent';
        if (!isAbsent || !login) {
            return null;
        }
        let account = login;
        if (candidate.isOrganization) {
            account = candidate.owner;
        }
        const isAnotherAccount = account !== candidate.owner;
        if (isAnotherAccount) {
            const presenceInAccount = await this.dataRepositoryPresence(account, repo, gitOptions);
            if (presenceInAccount !== 'absent') {
                return null;
            }
        }
        const toCreate: ImportRepositoryToCreate = {
            slug: candidate.dir.slug,
            repository: `${account}/${repo}`,
        };
        if (candidate.onStrategy) {
            toCreate.onStrategy = candidate.onStrategy;
        }
        return toCreate;
    }

    /**
     * Creates the Work's data repository the way the first generation does, under the person's Git
     * account, and points the Work at it. Answers `null` when there is none to write into, with
     * the reason in `result.warnings`: a repository of that name that already exists there is
     * never written into.
     */
    private async createDataRepository(
        content: ContentImport,
        owner: string,
        repo: string,
    ): Promise<{ owner: string; name: string } | null> {
        const { work, dir, result } = content;
        const slug = work.slug || dir.slug;
        const gitOptions = { ...content.gitOptions, workId: work.id };
        let answered: GitRepository;
        try {
            answered = await this.gitFacade.createRepository(
                {
                    name: repo,
                    description: `machine-readable data for ${slug}`,
                    organization: work.organization ? owner : undefined,
                    isPrivate: true,
                },
                gitOptions,
            );
        } catch (error) {
            if (error instanceof NoGitCredentialsError) {
                leaveContentOut(result, slug, CONNECT_GIT_PROVIDER);
                return null;
            }
            leaveContentOut(
                result,
                slug,
                `the repository "${repo}" could not be created (${getErrorMessage(error)}). Check in ${GIT_PROVIDERS_SETTINGS} that your connection may create repositories, then import the file again.`,
            );
            return null;
        }
        await recordCreatedContentRepository({
            work,
            role: 'data',
            repository: answered,
            store: async (record) => {
                await this.workRepository.update(work.id, record);
            },
            warn: (message) => this.logger.warn(message),
        });
        const isCreatedNow = wasCreatedNow(answered);
        if (!isCreatedNow) {
            leaveContentOut(
                result,
                slug,
                `a repository named "${answered.fullName}" already exists in your Git account and was left as it is. Rename it on GitHub, then import the file again.`,
            );
            return null;
        }
        let expectedOwner = answered.owner;
        if (work.organization) {
            expectedOwner = owner;
        }
        const created = assertCreatedRepositoryTarget(
            answered,
            expectedOwner,
            repo,
            'Data repository',
        );
        this.logger.log(`Created data repository ${created.fullName} for imported work "${slug}"`);
        (result.createdRepositories ??= []).push(created.fullName);
        await this.pointWorkAtOwner(work, created.owner);
        return created;
    }

    /**
     * The content arrived under the owner in the file, so the Work is one in use from now on. A
     * Work the import moved keeps the owner it came from: the next import finds it by that.
     */
    private async forgetArrivedImport(work: any, importedFromOwner: string | null): Promise<void> {
        const isUnmoved = Boolean(importedFromOwner) && importedFromOwner === work.owner;
        if (!isUnmoved) {
            return;
        }
        await this.workRepository.update(work.id, { importedFromOwner: null });
    }

    /** The Work's repositories now live under `owner`, the account its new repository was made in. */
    private async pointWorkAtOwner(work: any, owner: string): Promise<void> {
        const current = work.getRepoOwner?.() || work.owner;
        if (current === owner) {
            return;
        }
        await this.workRepository.update(work.id, { owner });
        work.owner = owner;
    }

    private async importWorkRepoData(
        work: any,
        dir: ExportedWork,
        user: any,
        result: ImportResult,
        target: ContentTarget,
    ): Promise<void> {
        if (!hasRepositoryContent(dir)) {
            return;
        }

        try {
            const committer = user.asCommitter?.() || { name: user.username, email: user.email };
            const gitOptions = { userId: user.id || work.userId, providerId: dir.gitProvider };
            const isWritten = await this.writeIntoDataRepository(
                { work, dir, user, committer, gitOptions, result },
                target.mayCreateRepository,
            );
            if (!isWritten) {
                return;
            }
            await this.forgetArrivedImport(work, target.importedFromOwner);
        } catch (error) {
            this.logger.warn(
                `Failed to import repo data for work "${dir.slug}": ${error instanceof Error ? error.message : String(error)}`,
            );
            result.warnings.push(
                `Repo data for work "${dir.slug}" could not be imported: ${error instanceof Error ? error.message : String(error)}`,
            );
            (result.worksWithoutContent ??= []).push(dir.slug);
        }
    }

    /**
     * Writes the content into the Work's data repository, which is created first when it is
     * missing and may be. Answers `false` when the content stays out. The copy of the repository
     * is shared with every other save of the Work, so it is pulled, written, committed and pushed
     * in one turn on it. The repository that is created has a copy of its own, under the login it
     * was created in, and gets a turn on that one once the first is given back: a turn asked for
     * inside another one on the same copy would never come.
     */
    private async writeIntoDataRepository(
        content: ContentImport,
        mayCreateRepository: boolean,
    ): Promise<boolean> {
        const { work, dir, user, committer, gitOptions } = content;
        const providerId = dir.gitProvider;
        const owner = work.getRepoOwner?.() || dir.owner || user.username;
        const repo = `${work.slug || dir.slug}-data`;

        const copy = { providerId, owner, repo };
        const { state } = await inTurnOnSharedCheckout(copy, async () => {
            const opened = await this.openDataRepository(content, owner, repo, mayCreateRepository);
            if (opened.state === 'open') {
                await this.writeRepositoryContent(content, copy, opened.clone);
            }
            return opened;
        });
        if (state !== 'absent') {
            return state === 'open';
        }

        const created = await this.createDataRepository(content, owner, repo);
        if (!created) {
            return false;
        }
        const createdCopy = { providerId, owner: created.owner, repo: created.name };
        await inTurnOnSharedCheckout(createdCopy, async () => {
            const clone = await cloneFreshRepository(
                this.gitFacade,
                {
                    owner: created.owner,
                    repo: created.name,
                    committer,
                    ...gitOptions,
                    workId: work.id,
                },
                this.logger,
            );
            await this.writeRepositoryContent(content, createdCopy, clone);
        });
        return true;
    }

    /**
     * Writes the content into the clone `dest`, then commits and pushes it. A push refused because
     * somebody pushed after the pull, such as another process from a copy of its own, is tried once
     * more with the content written again on top of theirs. Content that can't be pushed is taken
     * back: the next save would otherwise publish what the person was told is missing.
     */
    private async writeRepositoryContent(
        content: ContentImport,
        { providerId, owner, repo }: SharedCheckout,
        dest: string,
    ): Promise<void> {
        const { committer, gitOptions } = content;
        const dir = this.withUsableSlugs(content.dir, content.result);
        try {
            await commitAndPushChange(this.gitFacade, {
                provider: providerId,
                owner,
                repo,
                dir: dest,
                committer,
                gitOptions,
                writeAndStage: (touched) => this.writeAndStageContent(dir, dest, touched),
                commitMessage: () => importCommitMessage(content.dir),
            });
        } catch (error) {
            if (!(error instanceof NothingToImportError)) {
                throw error;
            }
            // The files match a commit that never left the copy, as an import cut off before its
            // push leaves one: it still has to reach the repository.
            const hasUnsent = await hasUnsentCommit(this.gitFacade, providerId, dest);
            if (hasUnsent) {
                await this.gitFacade.push({ dir: dest }, gitOptions);
            }
        }
    }

    /**
     * `dir` without the items and comparisons whose slug can't name a folder, each with a warning.
     *
     * Security: the slug becomes a directory/file name on disk via path.join with no confinement,
     * so reject any slug with traversal/illegal chars to prevent writing outside the cloned data
     * repo (path traversal). Legitimate exports always carry a canonical slug, so this is a no-op
     * for valid input.
     */
    private withUsableSlugs(dir: ExportedWork, result: ImportResult): ExportedWork {
        const items = dir.items?.filter((item) => {
            const isUsable = !item.slug || SLUG_PATTERN.test(item.slug);
            if (!isUsable) {
                result.warnings.push(
                    `Skipped item with invalid slug "${item.slug}" in work "${dir.slug}"`,
                );
            }
            return isUsable;
        });
        const comparisons = dir.comparisons?.filter((comparison) => {
            const isUsable = SLUG_PATTERN.test(comparison.slug);
            if (!isUsable) {
                result.warnings.push(
                    `Skipped comparison with invalid slug "${comparison.slug}" in work "${dir.slug}"`,
                );
            }
            return isUsable;
        });
        return { ...dir, items, comparisons };
    }

    /** Writes the content into the clone `dest` and stages it, each file it writes in `touched`. */
    private async writeAndStageContent(
        dir: ExportedWork,
        dest: string,
        touched: string[],
    ): Promise<void> {
        const data = await DataRepository.create(dest);
        await data.ensureWorksExist();

        await writeSettings(data, dir, touched);
        await writeLists(data, dir, touched);
        await writeItems(data, dir, touched);
        await writeComparisons(data, dir, touched);

        const changes = await this.gitFacade.getStatus(dir.gitProvider, dest);
        const hasChanged = changes.some((change) => isUnderAny(change.path, touched));
        if (!hasChanged) {
            throw new NothingToImportError();
        }
        await this.gitFacade.addAll(dir.gitProvider, dest, { paths: touched });
    }
}

/** The repository holds the content already: there is nothing to commit. */
class NothingToImportError extends Error {}

/** Whether `file` is one of `places` or lies in one of them, all named as git names its paths. */
function isUnderAny(file: string, places: readonly string[]): boolean {
    return places.some((place) => file === place || file.startsWith(`${place}/`));
}

async function writeSettings(
    data: DataRepository,
    dir: ExportedWork,
    touched: string[],
): Promise<void> {
    if (hasSiteConfig(dir)) {
        touched.push(data.getConfigFile());
        await data.writeConfig(dir.siteConfig as any);
    }
    if (hasMarkdownTemplate(dir)) {
        touched.push(...data.getMarkdownTemplateFiles());
        await data.writeMarkdownTemplate(
            dir.markdownTemplate?.header || '',
            dir.markdownTemplate?.footer || '',
        );
    }
}

async function writeLists(
    data: DataRepository,
    dir: ExportedWork,
    touched: string[],
): Promise<void> {
    if (dir.categories && dir.categories.length > 0) {
        touched.push(data.getListFile('categories'));
        await data.writeCategories(dir.categories as any);
    }
    if (dir.tags && dir.tags.length > 0) {
        touched.push(data.getListFile('tags'));
        await data.writeTags(dir.tags as any);
    }
    if (dir.collections && dir.collections.length > 0) {
        touched.push(data.getListFile('collections'));
        await data.writeCollections(dir.collections as any);
    }
}

async function writeItems(
    data: DataRepository,
    dir: ExportedWork,
    touched: string[],
): Promise<void> {
    for (const exported of dir.items ?? []) {
        const item = exported as ItemData;
        touched.push(data.getItemFolder(item.slug));
        // The article goes to the yml and to <slug>.md, as the generator and
        // a submitted item write it.
        await data.createItemDir(item);
        await data.writeItem(item);
        if (item.markdown) {
            await data.writeItemMarkdown(item, item.markdown);
        }
    }
}

async function writeComparisons(
    data: DataRepository,
    dir: ExportedWork,
    touched: string[],
): Promise<void> {
    for (const comparison of dir.comparisons ?? []) {
        touched.push(data.getComparisonFolder(comparison.slug));
        const { markdown, ...comparisonData } = comparison;
        await data.writeComparison(comparisonData as any);
        if (markdown) {
            await data.writeComparisonMarkdown(comparison.slug, markdown);
        }
    }
}

function importCommitMessage(dir: ExportedWork): string {
    const parts: string[] = [];
    if (dir.items && dir.items.length > 0) {
        parts.push(`${dir.items.length} items`);
    }
    if (dir.comparisons && dir.comparisons.length > 0) {
        parts.push(`${dir.comparisons.length} comparisons`);
    }
    if (hasSiteConfig(dir)) {
        parts.push('site config');
    }
    if (hasMarkdownTemplate(dir)) {
        parts.push('markdown template');
    }
    return `import: restore ${parts.join(', ')} from account export`;
}

type DataRepositoryPresence = 'absent' | 'present' | 'unknown' | 'no-git-account';

/** What the import check tells about repositories before anything is applied. */
interface RepositoryForecast {
    toCreate: ImportRepositoryToCreate[];
    withoutGitAccount: string[];
}

/** The connected Git login of each provider; a provider without a connected account apart. */
interface GitLogins {
    byProvider: Map<string, string>;
    withoutAccount: Set<string>;
}

/** A Work of the file for which the import could create a data repository. */
interface RepositoryCandidate {
    dir: ExportedWork;
    /** The short name of the Work the import writes into. */
    workSlug: string;
    /** The owner the import looks the repository up under. */
    owner: string;
    onStrategy?: 'overwrite' | 'rename';
    isOrganization?: boolean;
}

function countSlugs(works: Work[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const work of works) {
        counts.set(work.slug, (counts.get(work.slug) ?? 0) + 1);
    }
    return counts;
}

/** One Work's content on its way into its data repository. */
interface ContentImport {
    work: Work;
    dir: ExportedWork;
    user: User;
    committer: GitCommitter;
    gitOptions: { userId: string; providerId: string };
    result: ImportResult;
}

/** What the import finds when it opens the data repository it writes a Work's content into. */
type OpenedRepository =
    { state: 'open'; clone: string } | { state: 'absent' } | { state: 'left out' };

/** What the import knows about the Work whose content it writes. */
interface ContentTarget {
    /** Its data repository may be created: the import made it now, or its content never arrived. */
    mayCreateRepository: boolean;
    /** `Work.importedFromOwner` as stored, which no default read loads. */
    importedFromOwner: string | null;
}

/** What `findEarlierWork` found for one entry of the file. */
interface EarlierWork {
    work: Work | null;
    others: Work[];
    sameNamed: Work | null;
}

/** `owner/slug`, or the slug alone for a Work that stores no owner. */
function nameWithOwner(work: Work): string {
    if (!work.owner) {
        return work.slug;
    }
    return `${work.owner}/${work.slug}`;
}

function ambiguousEarlierWorkWarning(slug: string, earlier: EarlierWork): string {
    const candidates = [earlier.work, ...earlier.others].filter((work) => work !== null);
    const names = candidates.map(nameWithOwner).join(', ');
    return `"${slug}" was not overwritten: an earlier import made more than one of your Works from it (${names}). Choose "Import with new slug" to import it as another Work.`;
}

/** A create call answers an id only for a repository it made; one it found has none. */
function wasCreatedNow(repository: GitRepository): boolean {
    return typeof repository.id === 'string' && repository.id.trim().length > 0;
}

function sharedNameReason(slug: string): string {
    return `another of your Works has the short name "${slug}", so no data repository was created for this one. Import the file again and choose "Import with new slug" for it.`;
}

/** The Work's repository content did not arrive; `reason` says why and what to do next. */
function leaveContentOut(result: ImportResult, slug: string, reason: string): void {
    result.warnings.push(
        `The content of work "${slug}" is in your file but not in a repository yet: ${reason}`,
    );
    (result.worksWithoutContent ??= []).push(slug);
}
