import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { GitFacadeService } from '../facades/git.facade';
import { AuthAccountRepository } from '../database/repositories/auth-account.repository';
import { UserRepository } from '../database/repositories/user.repository';
import { UserSyncConfigRepository } from './repositories/user-sync-config.repository';
import { AccountExportService } from './account-export.service';
import { AccountImportService } from './account-import.service';
import { redactSecrets } from '../utils/secret-scan';
import { ExportUnreadParts } from './export-unread-parts';
import {
    OWNER_WORKS_FOLDER,
    syncWorkFolders,
    textOfSafeFolderName,
    workFolderSeeds,
    type WorkFolderSeed,
} from './sync-work-folders';
import type { UnreadPlace, WorkContentPart } from './export-unread-parts';
import type {
    SyncStatus,
    ConfigureSyncDto,
    SyncPushOptions,
    AccountExportPayload,
    ExportedWork,
    ImportPreview,
    ConflictResolution,
    ImportResult,
} from './types';

const SYNC_REPO_NAME = 'ever-works-config';
const PROVIDER_ID = 'github';

// Security (path-traversal hardening): slugs are used verbatim as directory
// names under the cloned sync repo. `path.basename` alone is platform-dependent
// (POSIX leaves `..\\x` untouched, Windows strips it) and lets through reserved
// names like `.`/`..`, so we additionally require a strict allowlist matching
// the `slugifyText` output charset ([A-Za-z0-9_-]) before any path is built.
const SAFE_SLUG_PATTERN = /^[a-zA-Z0-9_-]+$/;

const KEPT_PARTS_NOTE =
    'These parts could not be read; where the repository has a copy from an earlier sync, it keeps that copy:';

const KEPT_COPIES_NOTE = 'Kept from an earlier sync:';

/** The files the sync writes into the folder of a Work. */
const WORK_FOLDER_FILES = [
    'config.json',
    'members.json',
    'domains.json',
    'plugins.json',
    'prompts.json',
    'schedule.json',
    'site-config.json',
    'markdown-template.json',
    'items.json',
    'categories.json',
    'tags.json',
    'collections.json',
    'comparisons.json',
];

@Injectable()
export class GitHubSyncService {
    private readonly logger = new Logger(GitHubSyncService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly authAccountRepository: AuthAccountRepository,
        private readonly userRepository: UserRepository,
        private readonly syncConfigRepository: UserSyncConfigRepository,
        private readonly exportService: AccountExportService,
        private readonly importService: AccountImportService,
    ) {}

    async getSyncStatus(userId: string): Promise<SyncStatus> {
        const hasOAuth = await this.hasGitHubOAuth(userId);
        const config = await this.syncConfigRepository.findByUser(userId);

        if (!config) {
            return { configured: false, hasOAuth };
        }

        return {
            configured: true,
            hasOAuth,
            repoOwner: config.repoOwner,
            repoName: config.repoName,
            lastPushAt:
                config.lastPushAt && !isNaN(config.lastPushAt.getTime())
                    ? config.lastPushAt.toISOString()
                    : undefined,
            lastPullAt:
                config.lastPullAt && !isNaN(config.lastPullAt.getTime())
                    ? config.lastPullAt.toISOString()
                    : undefined,
            lastSyncError: config.lastSyncError || undefined,
        };
    }

    async configureSyncRepo(userId: string, dto: ConfigureSyncDto): Promise<SyncStatus> {
        await this.ensureGitHubOAuth(userId);
        const gitOptions = { providerId: PROVIDER_ID, userId };

        let repoOwner: string;
        let repoName: string;

        if (dto.createNew) {
            // Get GitHub user info to determine owner
            const gitUser = await this.gitFacade.getUser(gitOptions);
            repoOwner = gitUser.login;
            repoName = SYNC_REPO_NAME;

            // Check if repo already exists
            const exists = await this.gitFacade.repositoryExists(repoOwner, repoName, gitOptions);

            if (!exists) {
                await this.gitFacade.createRepository(
                    {
                        name: repoName,
                        description: 'Ever Works account configuration backup',
                        isPrivate: true,
                    },
                    gitOptions,
                );
            } else {
                // Verify it's private
                const repo = await this.gitFacade.getRepository(repoOwner, repoName, gitOptions);
                if (repo && !repo.isPrivate) {
                    throw new BadRequestException(
                        'Repository must be private. Please make it private or choose a different repository.',
                    );
                }
            }
        } else if (dto.repoFullName) {
            const parts = dto.repoFullName.split('/');
            if (parts.length !== 2) {
                throw new BadRequestException(
                    'Invalid repository name. Expected format: owner/repo',
                );
            }
            repoOwner = parts[0];
            repoName = parts[1];

            // M-04: validate owner/repo character set against GitHub's
            // server-side rule (`^[A-Za-z0-9._-]+$`) before any network call.
            // The split-by-`/` above leaves the strings unchecked, so an
            // attacker passing `repoFullName: "evil.com/x#?frag"` would have
            // those characters reach the git facade's URL builder.
            const repoCoordPattern = /^[A-Za-z0-9._-]+$/;
            if (!repoCoordPattern.test(repoOwner) || !repoCoordPattern.test(repoName)) {
                throw new BadRequestException(
                    'Invalid repository name. Owner and repo may only contain letters, digits, dot, underscore, and hyphen.',
                );
            }

            // M-04 (ownership check): the OAuth-linked GitHub identity's
            // login must match the supplied owner — covers the personal-repo
            // case. Without this an attacker could point the sync at any
            // private repo whose existence they know; the subsequent push
            // would fail at GitHub's auth layer, but the configure-step
            // would still bind the platform's record to a foreign repo.
            //
            // Org-owned repos: the GitUser interface doesn't currently
            // expose the user's org list, so we fall back to "if the repo
            // returns without throwing AND is private, trust GitHub's own
            // access check". A subsequent `push` will surface any access
            // mismatch immediately, so the residual risk is small.
            const gitUser = await this.gitFacade.getUser(gitOptions);
            const ownsRepo = gitUser?.login?.toLowerCase() === repoOwner.toLowerCase();

            // Verify it exists and is private. If `getRepository` returns at
            // all, the OAuth token has at least read access — which combined
            // with the login-match check above (or a successful org-repo
            // fetch) is a reasonable proxy for "user is authorized to
            // configure sync against this repo".
            const repo = await this.gitFacade.getRepository(repoOwner, repoName, gitOptions);
            if (!repo) {
                throw new BadRequestException(
                    `Repository "${dto.repoFullName}" not found or inaccessible`,
                );
            }
            if (!ownsRepo) {
                // Org repo path — log it so audits can see who's pointing
                // sync at a non-personal-namespace repo.
                this.logger.warn(
                    `account.sync.configure: user=${userId} pointing sync at non-personal repo ${repoOwner}/${repoName} (oauth-user=${gitUser?.login})`,
                );
            }
            if (!repo.isPrivate) {
                throw new BadRequestException(
                    'Repository must be private. Syncing to public repositories is not allowed for security reasons.',
                );
            }
        } else {
            throw new BadRequestException('Either createNew or repoFullName must be provided');
        }

        await this.syncConfigRepository.upsert(userId, {
            provider: PROVIDER_ID,
            repoOwner,
            repoName,
        });

        return this.getSyncStatus(userId);
    }

    async pushToGitHub(userId: string, options: SyncPushOptions = {}): Promise<void> {
        const config = await this.syncConfigRepository.findByUser(userId);
        if (!config) {
            throw new ConflictException(
                'Sync not configured. Please configure a repository first.',
            );
        }

        const gitOptions = { providerId: PROVIDER_ID, userId };

        try {
            // Review-fix C3: forward the v2-tail toggles so the
            // GitHub sync push actually picks up Agents/Skills/Tasks.
            // Defaults: Agents + Skills auto-mirror (small footprint),
            // Tasks opt-in (volume), Task chat double-opt-in (bloat).
            const unread = new ExportUnreadParts();
            const payload = await this.exportService.exportAccountData(
                userId,
                {
                    includeSecrets: options.includeSecrets || config.includeSecrets,
                    includeAgents: options.includeAgents ?? true,
                    includeSkills: options.includeSkills ?? true,
                    includeTasks: options.includeTasks ?? false,
                    includeTaskChat: options.includeTaskChat ?? false,
                },
                unread,
            );

            const user = await this.userRepository.findById(userId);
            const committer =
                user && user.email ? { name: user.username, email: user.email } : undefined;

            // Clone or pull the repo
            const dir = await this.gitFacade.cloneOrPull(
                { owner: config.repoOwner, repo: config.repoName, committer },
                gitOptions,
            );

            // Write structured files
            const keptCopies = this.writeExportFiles(
                dir,
                payload,
                unread.places,
                unread.worksWithEmptyRepository,
            );

            // Stage, commit, push
            await this.gitFacade.addAll(PROVIDER_ID, dir);
            const status = await this.gitFacade.getStatus(PROVIDER_ID, dir);
            if (status.length === 0) {
                this.logger.log('No changes to push');
                return;
            }

            await this.gitFacade.commit(
                PROVIDER_ID,
                dir,
                syncCommitMessage(payload.notRead, keptCopies),
                committer,
            );
            await this.gitFacade.push({ dir }, gitOptions);

            await this.syncConfigRepository.updateLastPush(userId);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            // Security (info-leak): sanitize before persisting/echoing.
            await this.syncConfigRepository.updateError(userId, this.sanitizeSyncError(message));
            throw error;
        }
    }

    async pullFromGitHub(userId: string): Promise<ImportPreview> {
        const config = await this.syncConfigRepository.findByUser(userId);
        if (!config) {
            throw new ConflictException(
                'Sync not configured. Please configure a repository first.',
            );
        }

        const gitOptions = { providerId: PROVIDER_ID, userId };

        try {
            const user = await this.userRepository.findById(userId);
            const committer =
                user && user.email ? { name: user.username, email: user.email } : undefined;

            const dir = await this.gitFacade.cloneOrPull(
                { owner: config.repoOwner, repo: config.repoName, committer },
                gitOptions,
            );

            const payload = this.readExportFiles(dir);
            if (!payload) {
                return {
                    valid: false,
                    errors: ['No valid configuration found in repository'],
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

            // GitHub pull always ignores secrets — force includesSecrets to false
            payload.includesSecrets = false;

            return this.importService.previewImport(userId, payload);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            // Security (info-leak): sanitize before persisting/echoing.
            await this.syncConfigRepository.updateError(userId, this.sanitizeSyncError(message));
            throw error;
        }
    }

    async applyPull(userId: string, resolutions: ConflictResolution[]): Promise<ImportResult> {
        const config = await this.syncConfigRepository.findByUser(userId);
        if (!config) {
            throw new ConflictException(
                'Sync not configured. Please configure a repository first.',
            );
        }

        const gitOptions = { providerId: PROVIDER_ID, userId };

        try {
            const user = await this.userRepository.findById(userId);
            const committer =
                user && user.email ? { name: user.username, email: user.email } : undefined;

            const dir = await this.gitFacade.cloneOrPull(
                { owner: config.repoOwner, repo: config.repoName, committer },
                gitOptions,
            );

            const payload = this.readExportFiles(dir);
            if (!payload) {
                return {
                    success: false,
                    worksCreated: 0,
                    worksUpdated: 0,
                    worksSkipped: 0,
                    userPluginsImported: 0,
                    errors: ['No valid configuration found in repository'],
                    warnings: [],
                };
            }

            // GitHub pull always ignores secrets — they are masked in the repo
            payload.includesSecrets = false;

            const result = await this.importService.applyImport(userId, payload, resolutions);
            if (result.success) {
                await this.syncConfigRepository.updateLastPull(userId);
            }
            return result;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            // Security (info-leak): sanitize before persisting/echoing.
            await this.syncConfigRepository.updateError(userId, this.sanitizeSyncError(message));
            throw error;
        }
    }

    async removeSyncConfig(userId: string): Promise<void> {
        await this.syncConfigRepository.delete(userId);
    }

    /**
     * Security helper: resolve a slug to a directory under `baseDir`, rejecting
     * anything that is not a strict `[A-Za-z0-9_-]+` token or that would escape
     * `baseDir` once resolved. Returns the safe absolute path, or `null` when
     * the slug must be skipped. Mirrors the path-confinement check used by
     * `KnowledgeBaseGitMirrorService.resolveInsideKbRoot`.
     */
    private safeSlugDir(baseDir: string, slug: string): string | null {
        const safeName = path.basename(slug);
        // Reject empty results and anything outside the slug allowlist before
        // building a path — defends against platform-dependent `basename`
        // behaviour and OS-reserved names (`.`, `..`, etc.).
        if (!safeName || safeName !== slug || !SAFE_SLUG_PATTERN.test(safeName)) {
            return null;
        }
        // Build the path in the same `path.join` form the original code used so
        // the return value is identical for legitimate slugs. Resolve BOTH sides
        // only for the containment check — correct even when `baseDir` is not an
        // absolute, normalized path (otherwise path.resolve would prepend the cwd
        // drive to the child but not to the bare root, rejecting valid slugs).
        const dirPath = path.join(baseDir, safeName);
        const resolvedRoot = path.resolve(baseDir);
        const resolvedChild = path.resolve(baseDir, safeName);
        if (resolvedChild !== resolvedRoot && !resolvedChild.startsWith(resolvedRoot + path.sep)) {
            return null;
        }
        return dirPath;
    }

    /**
     * Security (secrets — defence-in-depth): the agent/skill/task bodies
     * are about to be durably written into a user-pointed GitHub repo's
     * git history. Agent file bodies are already hard-rejected for
     * secrets upstream (`AgentExportService.exportOne` → `assertNoSecrets`),
     * but the skill `instructionsMd` and task `description` + chat `body`
     * reach this serializer un-scanned. Redact (not hard-reject) so a body
     * that acquired a credential never lands in the remote repo, while a
     * single bad body never blocks the sync of everything else. Returns a
     * shallow clone with redacted fields so the source payload is never
     * mutated. No-op for clean (legitimate) bodies.
     */
    private redactBodyForRepo<T extends Record<string, any>>(
        row: T,
        bodyFields: Array<keyof T>,
    ): T {
        let clone: T | null = null;
        let total = 0;
        for (const field of bodyFields) {
            const value = row[field];
            if (typeof value !== 'string' || value.length === 0) continue;
            const { cleaned, redactions } = redactSecrets(value);
            if (redactions > 0) {
                if (!clone) clone = { ...row };
                (clone as Record<string, unknown>)[field as string] = cleaned;
                total += redactions;
            }
        }
        if (clone && total > 0) {
            this.logger.warn(
                `Redacted ${total} secret-like value(s) from a synced body before push`,
            );
            return clone;
        }
        return row;
    }

    /**
     * `kept` are the places of the parts the export could not read: each keeps the copy an
     * earlier sync wrote, so a failed read never replaces it with an empty part. The Works of
     * `emptyRepositories`, whose data repository holds no Work data, keep their content the
     * same way. Answers a line for each of those Works that did keep a copy.
     */
    private writeExportFiles(
        dir: string,
        payload: AccountExportPayload,
        kept: readonly UnreadPlace[] = [],
        emptyRepositories: readonly string[] = [],
    ): string[] {
        // Phase 19.5 — manifest carries the v2 tail counts when present
        // so a pull-side reader can decide which subdirs to walk
        // without crawling the whole tree first.
        const agents = payload.data.agents ?? [];
        const skills = payload.data.skills ?? [];
        const tasks = payload.data.tasks ?? [];
        const manifest: Record<string, unknown> = {
            version: payload.version,
            syncedAt: new Date().toISOString(),
            workCount: payload.data.works.length,
            includesSecrets: payload.includesSecrets,
            agentCount: agents.length,
            skillCount: skills.length,
            taskCount: tasks.length,
        };
        if (payload.notRead) {
            manifest.notRead = payload.notRead;
        }

        // Write profile
        this.writeJsonFile(path.join(dir, 'profile.json'), payload.data.profile);

        // Write user plugins
        const pluginsDir = path.join(dir, 'plugins');
        fs.mkdirSync(pluginsDir, { recursive: true });
        this.writeJsonFile(path.join(pluginsDir, 'user-plugins.json'), payload.data.userPlugins);

        // Write works
        const worksDir = path.join(dir, 'works');
        fs.mkdirSync(worksDir, { recursive: true });
        const keptCopies: string[] = [];
        const earlierOwners = new Map<string, string | null>();
        const earlierOwnerOf = (slug: string): string | null => {
            if (!earlierOwners.has(slug)) {
                earlierOwners.set(slug, this.earlierOwnerOf(worksDir, slug));
            }
            return earlierOwners.get(slug) ?? null;
        };
        const hasEarlierFolder = (segments: readonly string[]): boolean => {
            const folder = this.workFolderPath(dir, segments);
            return folder !== null && isPlainFile(path.join(folder, 'config.json'));
        };
        const works = this.worksWithSafeSlugs(payload.data.works, worksDir);
        const folders = syncWorkFolders(works, earlierOwnerOf, hasEarlierFolder);
        const seeds = workFolderSeeds(works, folders, earlierOwnerOf, hasEarlierFolder);
        this.seedWorkFolders(dir, folders, seeds);
        const ownerFolders = new Set<string>();

        for (const [index, work] of works.entries()) {
            const dirPath = this.workFolderPath(dir, folders[index]);
            if (!dirPath) {
                this.logger.warn(`Skipping work with invalid slug: ${work.slug}`);
                continue;
            }
            if (folders[index][0] === OWNER_WORKS_FOLDER) {
                ownerFolders.add(dirPath);
            }
            fs.mkdirSync(dirPath, { recursive: true });

            const {
                members,
                customDomains,
                workPlugins,
                advancedPrompts,
                schedule,
                siteConfig,
                markdownTemplate,
                items,
                categories,
                tags,
                collections,
                comparisons,
                ...config
            } = work;
            this.writeJsonFile(path.join(dirPath, 'config.json'), config);
            this.writeJsonFile(path.join(dirPath, 'members.json'), members);
            this.writeJsonFile(path.join(dirPath, 'domains.json'), customDomains);
            this.writeJsonFile(path.join(dirPath, 'plugins.json'), workPlugins);

            const unreadParts = keptWorkParts(kept, work.slug);
            const hasEmptyRepository = emptyRepositories.includes(work.slug);
            let keptForEmptyRepository = false;
            const writePart = (
                fileName: string,
                content: unknown,
                hasContent: boolean,
                part?: WorkContentPart,
            ) => {
                const isContentPart = part !== undefined;
                const keepsForEmptyRepository = hasEmptyRepository && isContentPart;
                const keepsEarlier = keepsForEmptyRepository || isUnreadWorkPart(unreadParts, part);
                const keptEarlier = this.writeOrRemovePart(
                    path.join(dirPath, fileName),
                    content,
                    hasContent,
                    keepsEarlier,
                );
                if (keptEarlier && keepsForEmptyRepository) {
                    keptForEmptyRepository = true;
                }
            };
            writePart('prompts.json', advancedPrompts, hasEntries(advancedPrompts));
            writePart('schedule.json', schedule, Boolean(schedule));
            writePart('site-config.json', siteConfig, hasEntries(siteConfig), 'siteConfig');
            writePart(
                'markdown-template.json',
                markdownTemplate,
                hasTemplateText(markdownTemplate),
                'markdownTemplate',
            );
            writePart('items.json', items, hasRows(items), 'items');
            writePart('categories.json', categories, hasRows(categories), 'categories');
            writePart('tags.json', tags, hasRows(tags), 'tags');
            writePart('collections.json', collections, hasRows(collections), 'collections');
            const comparisonsPath = path.join(dirPath, 'comparisons.json');
            const comparisonRows = this.withKeptComparisonTexts(
                comparisons ?? [],
                comparisonsPath,
                keptComparisonSlugs(kept, work.slug),
            );
            writePart('comparisons.json', comparisonRows, hasRows(comparisons), 'comparisons');
            if (keptForEmptyRepository) {
                keptCopies.push(
                    `Work ${work.slug}: its data repository holds no Work data now, the last copy was kept`,
                );
            }
        }
        // A Work the export did not read may be missing from this push for that reason alone.
        if (!payload.notRead) {
            this.removeLeftOwnerFolders(dir, ownerFolders);
        }
        if (keptCopies.length > 0) {
            manifest.keptCopies = keptCopies;
        }
        this.writeJsonFile(path.join(dir, 'manifest.json'), manifest);

        // Phase 19.5 — Agents/Skills/Tasks v2 tail. Each section
        // becomes its own subdir for cleaner diffs in the sync repo:
        // an Agent SOUL.md edit shows up as a single-file diff instead
        // of a json-blob rewrite. One json file per row, slug-keyed
        // (slugs are unique within (ownerType, ownerId) so cross-tenant
        // collisions are not a concern for the sync repo's
        // single-tenant layout).
        if (agents.length > 0) {
            const agentsDir = path.join(dir, 'agents');
            fs.mkdirSync(agentsDir, { recursive: true });
            for (const agent of agents) {
                const safeDir = this.safeSlugDir(agentsDir, agent.identity.slug);
                if (!safeDir) {
                    this.logger.warn(`Skipping agent with invalid slug: ${agent.identity.slug}`);
                    continue;
                }
                this.writeJsonFile(`${safeDir}.json`, agent);
            }
        }
        if (skills.length > 0) {
            const skillsDir = path.join(dir, 'skills');
            fs.mkdirSync(skillsDir, { recursive: true });
            for (const skill of skills) {
                const safeDir = this.safeSlugDir(skillsDir, skill.slug);
                if (!safeDir) {
                    this.logger.warn(`Skipping skill with invalid slug: ${skill.slug}`);
                    continue;
                }
                // Security: scrub secrets from the skill body before it lands
                // in the remote repo (the skill-write path scans on save, but
                // this sync serializer otherwise bypasses that hygiene).
                const skillPath = `${safeDir}.json`;
                const keptSkill = this.withKeptParts(
                    skill,
                    skillPath,
                    keptKeysOf(kept, 'skills', skill.slug),
                );
                const safeSkill = this.redactBodyForRepo(keptSkill, [
                    'instructionsMd',
                    'description',
                ]);
                this.writeJsonFile(skillPath, safeSkill);
            }
        }
        if (tasks.length > 0) {
            const tasksDir = path.join(dir, 'tasks');
            fs.mkdirSync(tasksDir, { recursive: true });
            for (const task of tasks) {
                const safeDir = this.safeSlugDir(tasksDir, task.slug);
                if (!safeDir) {
                    this.logger.warn(`Skipping task with invalid slug: ${task.slug}`);
                    continue;
                }
                // Security: scrub secrets from the task description AND every
                // chat-message body before writing to the remote repo. Task
                // descriptions/chat are redact-on-save (not hard-reject), so a
                // body could legitimately have carried a secret pre-scan; this
                // mirrors that posture on the sync-out path.
                const taskPath = `${safeDir}.json`;
                const keptTask = this.withKeptParts(
                    task,
                    taskPath,
                    keptKeysOf(kept, 'tasks', task.slug),
                );
                let safeTask = this.redactBodyForRepo(keptTask, ['description']);
                if (Array.isArray(safeTask.chat) && safeTask.chat.length > 0) {
                    let chatChanged = false;
                    const safeChat = safeTask.chat.map((m) => {
                        const redacted = this.redactBodyForRepo(m, ['body']);
                        if (redacted !== m) chatChanged = true;
                        return redacted;
                    });
                    if (chatChanged) {
                        safeTask = { ...safeTask, chat: safeChat };
                    }
                }
                this.writeJsonFile(taskPath, safeTask);
            }
        }
        return keptCopies;
    }

    /**
     * `row` with the fields in `keys` taken from the copy an earlier sync wrote at
     * `filePath`, or left out when that copy has none. Without an earlier copy, `row` is
     * written as the export gave it.
     */
    private withKeptParts<T extends Record<string, any>>(
        row: T,
        filePath: string,
        keys: readonly string[],
    ): T {
        if (keys.length === 0) {
            return row;
        }
        const earlier = this.readEarlierCopy(filePath);
        if (!isJsonObject(earlier)) {
            return row;
        }
        const kept: Record<string, unknown> = { ...row };
        for (const key of keys) {
            if (!Object.prototype.hasOwnProperty.call(earlier, key)) {
                delete kept[key];
                continue;
            }
            if (hasKeptForm(key, earlier[key])) {
                kept[key] = earlier[key];
            }
        }
        return kept as T;
    }

    /** `comparisons` with the text of each one in `slugs` taken from the earlier copy. */
    private withKeptComparisonTexts<T extends { slug: string; markdown?: string }>(
        comparisons: T[],
        filePath: string,
        slugs: ReadonlySet<string>,
    ): T[] {
        if (slugs.size === 0) {
            return comparisons;
        }
        const earlier = this.readEarlierCopy(filePath);
        if (!Array.isArray(earlier)) {
            return comparisons;
        }
        const earlierTexts = new Map<string, string>();
        for (const entry of earlier) {
            if (!isJsonObject(entry)) {
                continue;
            }
            if (typeof entry.slug !== 'string') {
                continue;
            }
            if (typeof entry.markdown !== 'string') {
                continue;
            }
            earlierTexts.set(entry.slug, entry.markdown);
        }
        return comparisons.map((comparison) => {
            const earlierText = earlierTexts.get(comparison.slug);
            if (!slugs.has(comparison.slug) || earlierText === undefined) {
                return comparison;
            }
            return { ...comparison, markdown: earlierText };
        });
    }

    /**
     * A part with content is written. A part the export read and found empty loses its file,
     * so the repository looks like that of a Work that never had it and a restore brings
     * nothing back: every reader of this layout reads a missing file as an empty part, while
     * an empty object in `schedule.json` would restore a schedule. With `keepsEarlier`, for a
     * part the export could not read, the file an earlier sync wrote stays. Answers whether
     * such a file was there and stayed.
     */
    private writeOrRemovePart(
        filePath: string,
        content: unknown,
        hasContent: boolean,
        keepsEarlier: boolean,
    ): boolean {
        if (hasContent) {
            this.writeJsonFile(filePath, content);
            return false;
        }
        if (keepsEarlier) {
            return isPlainFile(filePath);
        }
        this.removeEarlierCopy(filePath);
        return false;
    }

    /** Removes the file itself, never what a link in the repository points to. */
    private removeEarlierCopy(filePath: string): void {
        let entry: fs.Stats;
        try {
            entry = fs.lstatSync(filePath);
        } catch {
            return;
        }
        if (entry.isDirectory()) {
            return;
        }
        fs.unlinkSync(filePath);
    }

    /**
     * What an earlier sync wrote at `filePath`, or `null` when there is no plain file there to
     * trust. A link is refused for the same reason {@link readJsonDir} refuses one.
     */
    private readEarlierCopy(filePath: string): unknown {
        try {
            if (!fs.lstatSync(filePath).isFile()) {
                return null;
            }
            return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        } catch {
            return null;
        }
    }

    /**
     * Gives each folder of `seeds` the files the earlier sync wrote for its Work, or none, before
     * the Works are written. All are read before any is written, as two Works can trade folders.
     * A folder under `works-by-owner/` a Work left this way, and no Work is written to now, is
     * emptied too, so a pull never brings that Work back twice.
     */
    private seedWorkFolders(
        dir: string,
        folders: readonly string[][],
        seeds: readonly (WorkFolderSeed | null)[],
    ): void {
        const copies = seeds.map((seed) => this.readSeedFiles(dir, seed));
        const targets = new Set<string>();
        for (const segments of folders) {
            const target = this.workFolderPath(dir, segments);
            if (target) {
                targets.add(target);
            }
        }
        for (const [index, seed] of seeds.entries()) {
            const target = this.workFolderPath(dir, folders[index]);
            if (seed && target) {
                this.replaceWorkFiles(target, copies[index]);
            }
        }
        for (const seed of seeds) {
            const source = this.seedSourceFolder(dir, seed);
            const isOwnerFolder = seed?.from?.[0] === OWNER_WORKS_FOLDER;
            const isLeft = source !== null && !targets.has(source);
            if (isOwnerFolder && isLeft) {
                this.replaceWorkFiles(source, new Map());
                removeIfEmpty(source);
                removeIfEmpty(path.dirname(source));
            }
        }
        removeIfEmpty(path.join(dir, OWNER_WORKS_FOLDER));
    }

    /** The files a sync writes for a Work, as `seed.from` holds them; none without one. */
    private readSeedFiles(dir: string, seed: WorkFolderSeed | null): Map<string, Buffer> {
        const files = new Map<string, Buffer>();
        const source = this.seedSourceFolder(dir, seed);
        if (!source) {
            return files;
        }
        for (const fileName of WORK_FOLDER_FILES) {
            const filePath = path.join(source, fileName);
            if (isPlainFile(filePath)) {
                files.set(fileName, fs.readFileSync(filePath));
            }
        }
        return files;
    }

    /** The folder `seed` takes the files from, or `null` when it takes none. */
    private seedSourceFolder(dir: string, seed: WorkFolderSeed | null): string | null {
        const from = seed?.from;
        if (!from) {
            return null;
        }
        return this.workFolderPath(dir, from);
    }

    /** Makes the files a sync writes in `folder` exactly `files`; nothing else there changes. */
    private replaceWorkFiles(folder: string, files: ReadonlyMap<string, Buffer>): void {
        fs.mkdirSync(folder, { recursive: true });
        for (const fileName of WORK_FOLDER_FILES) {
            const filePath = path.join(folder, fileName);
            this.removeEarlierCopy(filePath);
            const content = files.get(fileName);
            if (content) {
                fs.writeFileSync(filePath, content);
            }
        }
    }

    /**
     * The Works whose short name is a safe folder name of `works/`; any other is skipped, as an
     * owner folder writes its short name in a form that would let it through.
     */
    private worksWithSafeSlugs(works: ExportedWork[], worksDir: string): ExportedWork[] {
        return works.filter((work) => {
            const isSafe = this.safeSlugDir(worksDir, work.slug) !== null;
            if (!isSafe) {
                this.logger.warn(`Skipping work with invalid slug: ${work.slug}`);
            }
            return isSafe;
        });
    }

    /** The folder at `segments` from the repository root, or `null` when one is not safe. */
    private workFolderPath(dir: string, segments: readonly string[]): string | null {
        let folder: string | null = dir;
        for (const segment of segments) {
            folder = this.safeSlugDir(folder, segment);
            if (!folder) {
                return null;
            }
        }
        return folder;
    }

    /** The owner an earlier sync wrote in `works/<slug>/config.json`; see `syncWorkFolders`. */
    private earlierOwnerOf(worksDir: string, slug: string): string | null {
        const folder = this.safeSlugDir(worksDir, slug);
        if (!folder) {
            return null;
        }
        const config = this.readEarlierCopy(path.join(folder, 'config.json'));
        if (!isJsonObject(config)) {
            return null;
        }
        if (typeof config.owner !== 'string') {
            return '';
        }
        return config.owner;
    }

    /**
     * Empties each Work folder under `works-by-owner/` this sync did not write, as the one a
     * transfer or a new short name left, so a restore never brings that Work back twice. Only
     * the files a sync writes go, each the way an emptied part goes; a folder goes once it
     * holds nothing else.
     */
    private removeLeftOwnerFolders(dir: string, written: ReadonlySet<string>): void {
        const ownersDir = path.join(dir, OWNER_WORKS_FOLDER);
        for (const owner of realChildFolders(ownersDir)) {
            const ownerDir = path.join(ownersDir, owner);
            for (const slug of realChildFolders(ownerDir)) {
                const workDir = path.join(ownerDir, slug);
                if (written.has(workDir)) {
                    continue;
                }
                for (const fileName of WORK_FOLDER_FILES) {
                    this.removeEarlierCopy(path.join(workDir, fileName));
                }
                removeIfEmpty(workDir);
            }
            removeIfEmpty(ownerDir);
        }
        removeIfEmpty(ownersDir);
    }

    /**
     * The Works of `works-by-owner/<owner>/<slug>/`, none in a repository without it. A folder
     * without its `config.json`, as one a sync emptied around a file of someone else, holds no
     * Work, and neither does one whose name is not a safe short name written the way a sync
     * writes it.
     */
    private readOwnerWorkFolders(dir: string): ExportedWork[] {
        const ownersDir = path.join(dir, OWNER_WORKS_FOLDER);
        const works: ExportedWork[] = [];
        for (const owner of realChildFolders(ownersDir)) {
            const ownerDir = path.join(ownersDir, owner);
            for (const folderName of realChildFolders(ownerDir)) {
                const slug = textOfSafeFolderName(folderName);
                const isSafeSlug = slug !== null && SAFE_SLUG_PATTERN.test(slug);
                const workDir = path.join(ownerDir, folderName);
                const holdsWork = isPlainFile(path.join(workDir, 'config.json'));
                if (isSafeSlug && holdsWork) {
                    works.push(this.readWorkFolder(workDir, slug));
                }
            }
        }
        return works;
    }

    /** The Work a synced folder holds; `slug` is the folder's name. */
    private readWorkFolder(dirPath: string, slug: string): ExportedWork {
        const config = this.readJsonFile(path.join(dirPath, 'config.json')) || {};
        const members = this.readJsonFile(path.join(dirPath, 'members.json')) || [];
        const customDomains = this.readJsonFile(path.join(dirPath, 'domains.json')) || [];
        const workPlugins = this.readJsonFile(path.join(dirPath, 'plugins.json')) || [];

        const advancedPrompts = this.readJsonFile(path.join(dirPath, 'prompts.json')) || undefined;
        const schedule = this.readJsonFile(path.join(dirPath, 'schedule.json')) || undefined;
        const siteConfig = this.readJsonFile(path.join(dirPath, 'site-config.json')) || undefined;
        const markdownTemplate =
            this.readJsonFile(path.join(dirPath, 'markdown-template.json')) || undefined;
        const items = this.readJsonFile(path.join(dirPath, 'items.json')) || [];
        const categories = this.readJsonFile(path.join(dirPath, 'categories.json')) || [];
        const tags = this.readJsonFile(path.join(dirPath, 'tags.json')) || [];
        const collections = this.readJsonFile(path.join(dirPath, 'collections.json')) || [];
        const comparisons = this.readJsonFile(path.join(dirPath, 'comparisons.json')) || [];

        return {
            ...config,
            slug,
            members,
            customDomains,
            workPlugins,
            advancedPrompts,
            schedule,
            siteConfig,
            markdownTemplate,
            items,
            categories,
            tags,
            collections,
            comparisons,
        };
    }

    private readExportFiles(dir: string): AccountExportPayload | null {
        const manifestPath = path.join(dir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            return null;
        }

        try {
            const manifest = this.readJsonFile(manifestPath);
            const profile = this.readJsonFile(path.join(dir, 'profile.json'));
            const userPlugins =
                this.readJsonFile(path.join(dir, 'plugins', 'user-plugins.json')) || [];

            const works: any[] = [];
            const worksDir = path.join(dir, 'works');

            if (fs.existsSync(worksDir)) {
                const slugs = fs
                    .readdirSync(worksDir, { withFileTypes: true })
                    .filter((d) => d.isDirectory())
                    .map((d) => d.name);

                for (const slug of slugs) {
                    const safeName = path.basename(slug);
                    if (safeName !== slug) continue;
                    works.push(this.readWorkFolder(path.join(worksDir, safeName), slug));
                }
            }
            works.push(...this.readOwnerWorkFolders(dir));

            // Phase 19.5 — Agents/Skills/Tasks v2 tail. Read whichever
            // subdirs are present; missing subdir => empty array (which
            // collapses to `undefined` on the payload via the filter
            // below, keeping v1 envelopes shaped exactly as before).
            const agents = this.readJsonDir(path.join(dir, 'agents'));
            const skills = this.readJsonDir(path.join(dir, 'skills'));
            const tasks = this.readJsonDir(path.join(dir, 'tasks'));

            const inferredVersion: 1 | 2 =
                agents.length > 0 || skills.length > 0 || tasks.length > 0 ? 2 : 1;

            return {
                version: (manifest.version === 2 ? 2 : inferredVersion) as 1 | 2,
                exportedAt: manifest.syncedAt || new Date().toISOString(),
                includesSecrets: manifest.includesSecrets || false,
                data: {
                    profile,
                    works,
                    userPlugins,
                    ...(agents.length > 0 ? { agents } : {}),
                    ...(skills.length > 0 ? { skills } : {}),
                    ...(tasks.length > 0 ? { tasks } : {}),
                },
            };
        } catch {
            return null;
        }
    }

    /**
     * Phase 19.5 helper — reads every `*.json` file in a directory and
     * returns the parsed objects. Returns empty array when the dir is
     * missing or unreadable. Filenames are NOT trusted — slug uniqueness
     * is re-validated on import.
     */
    private readJsonDir(dirPath: string): any[] {
        if (!fs.existsSync(dirPath)) return [];
        try {
            const rows: any[] = [];
            const names = fs
                .readdirSync(dirPath, { withFileTypes: true })
                // Security (symlink escape / path traversal): the directory
                // lives inside an attacker-controllable cloned sync repo. A
                // malicious repo can ship a symlink (e.g. `evil.json ->
                // /etc/passwd`) that `fs.readFileSync` would follow off-tree
                // and surface its contents in logs/parse errors. `Dirent`
                // uses lstat semantics, so a symlink reports `isFile()`
                // false today — but reject it EXPLICITLY (same posture as
                // WebsiteUpdateService.copyRepositoryFiles) so the guard can
                // never regress if the filter above is relaxed.
                .filter((d) => !d.isSymbolicLink?.() && d.isFile() && d.name.endsWith('.json'))
                .map((d) => d.name)
                .sort();
            for (const name of names) {
                try {
                    const parsed = this.readJsonFile(path.join(dirPath, name));
                    if (parsed) rows.push(parsed);
                } catch (err) {
                    this.logger.warn(
                        `Failed to parse ${name} in ${dirPath}: ${err instanceof Error ? err.message : err}`,
                    );
                }
            }
            return rows;
        } catch {
            return [];
        }
    }

    private writeJsonFile(filePath: string, data: any): void {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    }

    private readJsonFile(filePath: string): any {
        if (!fs.existsSync(filePath)) return null;
        const content = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(content);
    }

    /**
     * Security (info-leak): the raw git/provider error message is stored in
     * `lastSyncError` and reflected back to the client by `getSyncStatus`.
     * isomorphic-git / GitHub error strings can embed absolute filesystem
     * paths, internal hostnames, or token fragments. Redact secret-like
     * spans (reusing the shared scanner) and cap the length before it is
     * persisted/returned. Behaviour for the happy path is unchanged — this
     * only touches the error-reporting string.
     */
    private sanitizeSyncError(message: string): string {
        const { cleaned } = redactSecrets(message || '');
        const MAX = 500;
        return cleaned.length > MAX ? `${cleaned.slice(0, MAX)}…` : cleaned;
    }

    private async hasGitHubOAuth(userId: string): Promise<boolean> {
        const account = await this.authAccountRepository.findProviderAccount(userId, PROVIDER_ID);
        return !!account?.accessToken;
    }

    private async ensureGitHubOAuth(userId: string): Promise<void> {
        const hasOAuth = await this.hasGitHubOAuth(userId);
        if (!hasOAuth) {
            throw new ConflictException(
                'GitHub OAuth not connected. Please connect your GitHub account first.',
            );
        }
    }
}

/** The sync commit's message, with the parts the export could not read named in its body. */
function syncCommitMessage(
    notRead: readonly string[] | undefined,
    keptCopies: readonly string[] = [],
): string {
    const subject = `sync: update account configuration (${new Date().toISOString()})`;
    const message = [subject];
    if (notRead && notRead.length > 0) {
        message.push('', KEPT_PARTS_NOTE, ...notRead.map((line) => `- ${line}`));
    }
    if (keptCopies.length > 0) {
        message.push('', KEPT_COPIES_NOTE, ...keptCopies.map((line) => `- ${line}`));
    }
    return message.join('\n');
}

/**
 * The folders right inside `parent` whose names are safe, never a link; none when `parent` is
 * missing or is not a folder itself.
 */
function realChildFolders(parent: string): string[] {
    let entries: fs.Dirent[];
    try {
        if (!fs.lstatSync(parent).isDirectory()) {
            return [];
        }
        entries = fs.readdirSync(parent, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => SAFE_SLUG_PATTERN.test(name))
        .sort();
}

/** Removes the folder `folderPath` when it is a real one that holds nothing. */
function removeIfEmpty(folderPath: string): void {
    try {
        const isFolder = fs.lstatSync(folderPath).isDirectory();
        if (isFolder && fs.readdirSync(folderPath).length === 0) {
            fs.rmdirSync(folderPath);
        }
    } catch {
        return;
    }
}

/** A file itself is at `filePath`, not a link or a folder. */
function isPlainFile(filePath: string): boolean {
    try {
        return fs.lstatSync(filePath).isFile();
    } catch {
        return false;
    }
}

/** The fields of the row `slug` of `section` that keep the copy of an earlier sync. */
function keptKeysOf(
    places: readonly UnreadPlace[],
    section: 'tasks' | 'skills',
    slug: string,
): string[] {
    const keys: string[] = [];
    for (const place of places) {
        if (place.section === 'comparisons') {
            continue;
        }
        if (place.section !== section || place.slug !== slug) {
            continue;
        }
        keys.push(...keptKeysOfField(place.field));
    }
    return keys;
}

/** A Task's chat keeps its count of older messages with it, from the same copy. */
function keptKeysOfField(field: string): string[] {
    if (field === 'chat') {
        return ['chat', 'chatMessagesLeftOut'];
    }
    return [field];
}

/** The comparisons of the Work `workSlug` whose text keeps the copy of an earlier sync. */
function keptComparisonSlugs(places: readonly UnreadPlace[], workSlug: string): Set<string> {
    const slugs = new Set<string>();
    for (const place of places) {
        if (place.section !== 'comparisons' || place.workSlug !== workSlug) {
            continue;
        }
        slugs.add(place.slug);
    }
    return slugs;
}

/**
 * An earlier value is kept only in the form its field has, so a file edited by hand cannot
 * stop every later push: a count of older chat messages is a number, every other kept field
 * a list of objects.
 */
function hasKeptForm(key: string, earlier: unknown): boolean {
    if (key === 'chatMessagesLeftOut') {
        return typeof earlier === 'number';
    }
    return Array.isArray(earlier) && earlier.every(isJsonObject);
}

/** The content parts of the Work `workSlug` that the export could not read. */
function keptWorkParts(places: readonly UnreadPlace[], workSlug: string): Set<WorkContentPart> {
    const parts = new Set<WorkContentPart>();
    for (const place of places) {
        if (place.section !== 'works' || place.slug !== workSlug) {
            continue;
        }
        parts.add(place.field);
    }
    return parts;
}

/** A part kept in the Work's database, such as its schedule, is always read with the Work. */
function isUnreadWorkPart(
    unreadParts: ReadonlySet<WorkContentPart>,
    part: WorkContentPart | undefined,
): boolean {
    if (!part) {
        return false;
    }
    if (unreadParts.has('content')) {
        return true;
    }
    return unreadParts.has(part);
}

function hasRows(value: readonly unknown[] | undefined): boolean {
    return Array.isArray(value) && value.length > 0;
}

function hasEntries(value: object | null | undefined): boolean {
    if (!value) {
        return false;
    }
    return Object.keys(value).length > 0;
}

function hasTemplateText(template: { header?: string; footer?: string } | undefined): boolean {
    if (!template) {
        return false;
    }
    return Boolean(template.header || template.footer);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    return !Array.isArray(value);
}
