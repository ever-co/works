import { Injectable, Logger, Optional } from '@nestjs/common';
import { WorkRepository } from '../database/repositories/work.repository';
import { WorkMemberRepository } from '../database/repositories/work-member.repository';
import { WorkCustomDomainRepository } from '../database/repositories/work-custom-domain.repository';
import { UserPluginRepository } from '../plugins/repositories/user-plugin.repository';
import { WorkPluginRepository } from '../plugins/repositories/work-plugin.repository';
import { UserRepository } from '../database/repositories/user.repository';
import { WorkAdvancedPromptsRepository } from '../database/repositories/work-advanced-prompts.repository';
import { WorkScheduleRepository } from '../database/repositories/work-schedule.repository';
import { GitFacadeService } from '../facades/git.facade';
import { DataRepository } from '../generators/data-generator/data-repository';
import type {
    AccountExportPayload,
    ExportedProfile,
    ExportedOnboardingProfile,
    ExportedUserPreferences,
    ExportedWork,
    ExportedAdvancedPrompts,
    ExportedSchedule,
    ExportedComparison,
    ExportedMarkdownTemplate,
    ExportedWorkItem,
    ExportedWorkCategory,
    ExportedWorkTag,
    ExportedWorkCollection,
    ExportedUserPlugin,
    ExportOptions,
} from './types';
import { maskSecretSettings } from './types';
import { getActiveCapabilities } from '../plugins/utils/active-capabilities.util';
import { AgentsSkillsTasksExportService } from './agents-skills-tasks-export.service';
import { ExportUnreadParts } from './export-unread-parts';
import type { UnreadPlace, WorkContentPart } from './export-unread-parts';
import { hasRepositoryRole } from '../works/repository-work-guard';
import { readForPage } from '../utils/shared-checkout-reader.utils';

/**
 * What one Work's data repo holds, as {@link AccountExportService.readWorkRepoContent}
 * returns it. Named so the AW-22 workspace backup can depend on the shape
 * without restating it.
 */
export interface WorkRepoContent {
    items: ExportedWorkItem[];
    categories: ExportedWorkCategory[];
    tags: ExportedWorkTag[];
    collections: ExportedWorkCollection[];
    siteConfig?: Record<string, any>;
    comparisons: ExportedComparison[];
    markdownTemplate?: ExportedMarkdownTemplate;
}

/**
 * How many Works' data repos one account export reads at once. See
 * {@link AccountExportService.exportWorksInOrder}.
 */
const ACCOUNT_EXPORT_WORK_CONCURRENCY = 2;

@Injectable()
export class AccountExportService {
    private readonly logger = new Logger(AccountExportService.name);

    constructor(
        private readonly workRepository: WorkRepository,
        private readonly workMemberRepository: WorkMemberRepository,
        private readonly workCustomDomainRepository: WorkCustomDomainRepository,
        private readonly userPluginRepository: UserPluginRepository,
        private readonly workPluginRepository: WorkPluginRepository,
        private readonly userRepository: UserRepository,
        private readonly advancedPromptsRepository: WorkAdvancedPromptsRepository,
        private readonly scheduleRepository: WorkScheduleRepository,
        private readonly gitFacade: GitFacadeService,
        // Phase 19.6 — v2 payload tail. Optional() so the existing
        // single-arg constructors in tests + the AccountTransferModule's
        // current wiring don't break; when bound, the per-feature
        // toggles flip the tail on.
        @Optional() private readonly agentsSkillsTasksExport?: AgentsSkillsTasksExportService,
    ) {}

    /**
     * The whole export. A caller that keeps a copy of an earlier export, such as the GitHub
     * sync, passes its own `unread` to learn where the parts that could not be read sit.
     */
    async exportAccountData(
        userId: string,
        options: ExportOptions = {},
        unread: ExportUnreadParts = new ExportUnreadParts(),
    ): Promise<AccountExportPayload> {
        const { includeSecrets = false } = options;

        const user = await this.userRepository.findById(userId);
        if (!user) {
            throw new Error('User not found');
        }

        const works = await this.workRepository.findByUser(userId);

        // In order, a couple at a time — see `exportWorksInOrder`. This used
        // to be one `Promise.all` over every Work, i.e. a clone-or-pull of
        // every data repo at once on the API's single event loop.
        const exportedWorks: ExportedWork[] = [];
        for await (const exported of this.exportWorksInOrder(works, includeSecrets, unread)) {
            exportedWorks.push(exported);
        }

        const exportedUserPlugins = await this.exportUserPlugins(userId, includeSecrets);
        const { tailAgents, tailSkills, tailTasks } = await this.exportTailSections(
            userId,
            options,
            unread,
        );
        const hasTailRows = !!(tailAgents || tailSkills || tailTasks);

        return {
            version: hasTailRows ? 2 : 1,
            exportedAt: new Date().toISOString(),
            includesSecrets: includeSecrets,
            data: {
                profile: this.exportProfile(user),
                works: exportedWorks,
                userPlugins: exportedUserPlugins,
                ...(tailAgents ? { agents: tailAgents } : {}),
                ...(tailSkills ? { skills: tailSkills } : {}),
                ...(tailTasks ? { tasks: tailTasks } : {}),
            },
            ...this.notReadField(userId, unread),
        };
    }

    /**
     * The same payload as {@link exportAccountData}, as the fragments of its
     * JSON text — so `GET /api/account/export` can start answering at once
     * and keep bytes flowing while each Work's data repo is read.
     *
     * The export used to be built whole and then sent: every Work's repo
     * read, every item held in memory, one `JSON.stringify` of the lot, and
     * only then a first byte. On a large account that took longer than the
     * 100 s an edge proxy waits for a response, so the owner got a 524 and
     * nothing at all. Here the account, its plugins and the v2 tail — all
     * database reads — come first, so every failure the endpoint has always
     * answered with an error status still happens before the first fragment;
     * then each Work is serialised and released as it is read, a couple at a
     * time and in order.
     *
     * Joined, the fragments are exactly `JSON.stringify` of the payload
     * `exportAccountData` returns for the same data (same keys, same order),
     * so every consumer that parses the body sees the same document. Fragment
     * boundaries always fall between JSON tokens, so a caller may write
     * insignificant whitespace between two of them to keep a connection busy.
     */
    async *exportAccountDataChunks(
        userId: string,
        options: ExportOptions = {},
    ): AsyncGenerator<string, void, undefined> {
        const { includeSecrets = false } = options;

        const user = await this.userRepository.findById(userId);
        if (!user) {
            throw new Error('User not found');
        }
        const works = await this.workRepository.findByUser(userId);
        const unread = new ExportUnreadParts();
        const exportedUserPlugins = await this.exportUserPlugins(userId, includeSecrets);
        const { tailAgents, tailSkills, tailTasks } = await this.exportTailSections(
            userId,
            options,
            unread,
        );
        const hasTailRows = !!(tailAgents || tailSkills || tailTasks);

        yield `{"version":${hasTailRows ? 2 : 1},"exportedAt":${JSON.stringify(
            new Date().toISOString(),
        )},"includesSecrets":${JSON.stringify(includeSecrets)},"data":{"profile":${JSON.stringify(
            this.exportProfile(user),
        )},"works":[`;

        let index = 0;
        for await (const exported of this.exportWorksInOrder(works, includeSecrets, unread)) {
            yield `${index > 0 ? ',' : ''}${JSON.stringify(exported)}`;
            index += 1;
        }

        let tail = `],"userPlugins":${JSON.stringify(exportedUserPlugins)}`;
        if (tailAgents) tail += `,"agents":${JSON.stringify(tailAgents)}`;
        if (tailSkills) tail += `,"skills":${JSON.stringify(tailSkills)}`;
        if (tailTasks) tail += `,"tasks":${JSON.stringify(tailTasks)}`;
        tail += '}';
        const notRead = this.notReadField(userId, unread).notRead;
        if (notRead) tail += `,"notRead":${JSON.stringify(notRead)}`;
        yield `${tail}}`;
    }

    /**
     * The file's `notRead` list, only when a read failed, with one log line that counts the
     * parts and names none of them.
     */
    private notReadField(userId: string, unread: ExportUnreadParts): { notRead?: string[] } {
        const lines = unread.lines;
        if (lines.length === 0) {
            return {};
        }
        this.logger.warn(
            `Export for user ${userId} left out ${lines.length} part(s) it could not read`,
        );
        return { notRead: lines };
    }

    /**
     * Every Work's export, in the order given, with at most
     * {@link ACCOUNT_EXPORT_WORK_CONCURRENCY} being read at once.
     *
     * Each one costs a clone or pull of the Work's data repo — pure-JS git on
     * the API's only event loop — and holds that Work's whole content in
     * memory until it is serialised. All of them at once froze the process
     * and held the whole account in memory; one at a time would leave the
     * network idle while a repo is indexed. A small window keeps the order,
     * bounds both, and lets a consumer that stops reading stop the walk.
     *
     * A Work whose export rejects rejects this walk where it stands, exactly
     * as the `Promise.all` it replaces did; the others still in flight are
     * claimed so none of them surfaces as an unhandled rejection.
     */
    private async *exportWorksInOrder(
        works: readonly any[],
        includeSecrets: boolean,
        unread: ExportUnreadParts,
    ): AsyncGenerator<ExportedWork, void, undefined> {
        const inFlight: Promise<ExportedWork>[] = [];
        let next = 0;
        const startNext = () => {
            if (next >= works.length) return;
            const dir = works[next++];
            const pending = this.exportWork(dir.id, dir, includeSecrets, unread);
            pending.catch(() => undefined);
            inFlight.push(pending);
        };

        for (let i = 0; i < ACCOUNT_EXPORT_WORK_CONCURRENCY; i += 1) startNext();
        while (inFlight.length > 0) {
            const exported = await inFlight.shift()!;
            startNext();
            yield exported;
        }
    }

    private async exportUserPlugins(
        userId: string,
        includeSecrets: boolean,
    ): Promise<ExportedUserPlugin[]> {
        const userPlugins = await this.userPluginRepository.findByUser(userId);
        return userPlugins.map((up) => {
            const exported: ExportedUserPlugin = {
                pluginId: up.pluginId,
                enabled: up.enabled,
                autoEnableForWorks: up.autoEnableForWorks,
                settings: up.settings || {},
            };
            if (includeSecrets && up.secretSettings) {
                // Never export real secrets — only masked representations
                exported.secretSettings = maskSecretSettings(up.secretSettings);
            }
            return exported;
        });
    }

    /**
     * Phase 19.6 — collect the v2 tail when toggles are set + the tail
     * service is bound. Each section is opt-in; the tail is populated only
     * when the corresponding flag is true AND the resulting array has rows,
     * so the payload stays v1-shaped for legacy users.
     */
    private async exportTailSections(
        userId: string,
        options: ExportOptions,
        unread: ExportUnreadParts,
    ): Promise<{
        tailAgents: AccountExportPayload['data']['agents'];
        tailSkills: AccountExportPayload['data']['skills'];
        tailTasks: AccountExportPayload['data']['tasks'];
    }> {
        const wantsTail =
            (options.includeAgents || options.includeSkills || options.includeTasks) === true;
        let tailAgents: AccountExportPayload['data']['agents'];
        let tailSkills: AccountExportPayload['data']['skills'];
        let tailTasks: AccountExportPayload['data']['tasks'];
        if (wantsTail && this.agentsSkillsTasksExport) {
            try {
                const tail = await this.agentsSkillsTasksExport.exportTail(
                    userId,
                    {
                        includeAgents: options.includeAgents,
                        includeSkills: options.includeSkills,
                        includeTasks: options.includeTasks,
                        includeTaskChat: options.includeTaskChat,
                    },
                    unread,
                );
                if (tail.agents && tail.agents.length > 0) tailAgents = tail.agents;
                if (tail.skills && tail.skills.length > 0) tailSkills = tail.skills;
                if (tail.tasks && tail.tasks.length > 0) tailTasks = tail.tasks;
            } catch (err) {
                // Best-effort — a tail failure should not break the v1
                // export. Log and continue with the v1 payload.
                this.logger.warn(
                    `v2 tail export failed for user ${userId}: ${
                        err instanceof Error ? err.message : String(err)
                    }`,
                );
                unread.noneExported('Agents, Skills and Tasks');
            }
        }
        return { tailAgents, tailSkills, tailTasks };
    }

    /**
     * Serialize the account-level profile. Onboarding answers and account
     * preferences are user-authored settings, so they must round-trip —
     * without them an export/import silently resets the "What do you do"
     * answers (and every suggestion surface built on them) plus the digest
     * cadence and the notification/privacy opt-outs.
     *
     * Explicit `false` booleans are serialized (an opt-OUT is exactly the
     * value that must survive); only genuinely absent values are omitted so
     * the importing account keeps its own.
     */
    private exportProfile(user: any): ExportedProfile {
        const profile: ExportedProfile = {
            username: user.username,
            email: user.email,
            avatar: user.avatar || undefined,
        };

        const answers = user.onboardingState?.profile;
        if (answers && typeof answers === 'object') {
            const onboarding: ExportedOnboardingProfile = {};
            if (Array.isArray(answers.roles)) {
                onboarding.roles = answers.roles.filter(
                    (role: unknown): role is string => typeof role === 'string',
                );
            }
            if (typeof answers.teamSize === 'string' && answers.teamSize.length > 0) {
                onboarding.teamSize = answers.teamSize;
            }
            if (Object.keys(onboarding).length > 0) {
                profile.onboarding = onboarding;
            }
        }

        const preferences: ExportedUserPreferences = {};
        if (typeof user.digestFrequency === 'string' && user.digestFrequency.length > 0) {
            preferences.digestFrequency = user.digestFrequency;
        }
        if (typeof user.emailAgentAlerts === 'boolean') {
            preferences.emailAgentAlerts = user.emailAgentAlerts;
        }
        if (typeof user.emailTaskNotifications === 'boolean') {
            preferences.emailTaskNotifications = user.emailTaskNotifications;
        }
        if (typeof user.emailBudgetAlerts === 'boolean') {
            preferences.emailBudgetAlerts = user.emailBudgetAlerts;
        }
        if (typeof user.userResearchOptOut === 'boolean') {
            preferences.userResearchOptOut = user.userResearchOptOut;
        }
        if (Object.keys(preferences).length > 0) {
            profile.preferences = preferences;
        }

        return profile;
    }

    private async exportWork(
        workId: string,
        dir: any,
        includeSecrets: boolean,
        unread: ExportUnreadParts,
    ): Promise<ExportedWork> {
        const [members, customDomains, workPlugins, prompts, scheduleEntity] = await Promise.all([
            this.workMemberRepository.findByWork(workId),
            this.workCustomDomainRepository.findByWork(workId),
            this.workPluginRepository.findByWork(workId),
            this.advancedPromptsRepository.findByWorkId(workId),
            this.scheduleRepository.findByWorkId(workId),
        ]);

        // Fetch items, config, comparisons, and markdown template from the data repo
        const repoData = await this.fetchWorkRepoData(dir, unread);

        // Build schedule if configured
        let schedule: ExportedSchedule | undefined;
        if (scheduleEntity) {
            schedule = {
                cadence: scheduleEntity.cadence,
                status: scheduleEntity.status,
                billingMode: scheduleEntity.billingMode,
                alwaysCreatePullRequest: scheduleEntity.alwaysCreatePullRequest,
                maxFailureBeforePause: scheduleEntity.maxFailureBeforePause,
                providerOverrides: scheduleEntity.providerOverrides || undefined,
            };
        }

        // Build advanced prompts if any are set
        let advancedPrompts: ExportedAdvancedPrompts | undefined;
        if (prompts) {
            const p: ExportedAdvancedPrompts = {};
            if (prompts.relevanceAssessment) p.relevanceAssessment = prompts.relevanceAssessment;
            if (prompts.itemGeneration) p.itemGeneration = prompts.itemGeneration;
            if (prompts.itemExtraction) p.itemExtraction = prompts.itemExtraction;
            if (prompts.searchQuery) p.searchQuery = prompts.searchQuery;
            if (prompts.categorization) p.categorization = prompts.categorization;
            if (prompts.deduplication) p.deduplication = prompts.deduplication;
            if (prompts.sourceValidation) p.sourceValidation = prompts.sourceValidation;
            if (Object.keys(p).length > 0) advancedPrompts = p;
        }

        return {
            name: dir.name,
            slug: dir.slug,
            description: dir.description,
            owner: dir.owner || undefined,
            kind: dir.kind || undefined,
            providerRepositoryEnabled:
                typeof dir.providerRepositoryEnabled === 'boolean'
                    ? dir.providerRepositoryEnabled
                    : undefined,
            taskIsolation: dir.taskIsolation || undefined,
            // Serialize explicit null (= repo default branch) — omitting it
            // would make an overwrite import silently RETAIN a custom base.
            taskIsolationBaseBranch:
                dir.taskIsolationBaseBranch === undefined ? undefined : dir.taskIsolationBaseBranch,
            taskIsolationTargetRepo: dir.taskIsolationTargetRepo || undefined,
            taskBranchCleanup: dir.taskBranchCleanup || undefined,
            // Memory recall toggle — serialize the explicit boolean (a
            // deliberate `false` must round-trip; see ExportedWork).
            memoryRecallEnabled:
                typeof dir.memoryRecallEnabled === 'boolean' ? dir.memoryRecallEnabled : undefined,
            // App Launcher exposure (APW-11) — serialize the explicit boolean
            // AND an explicit `null` (= kind default): omitting the null would
            // make an overwrite import silently RETAIN an explicit choice.
            appLauncherExposed:
                typeof dir.appLauncherExposed === 'boolean' || dir.appLauncherExposed === null
                    ? dir.appLauncherExposed
                    : undefined,
            // Ingest routing claims (chat channels / teams / databases /
            // meetings). Serialize the object as-is when present; an
            // absent column exports as undefined so old importers and
            // old payloads both stay happy.
            externalRefs: dir.externalRefs ?? undefined,
            gitProvider: dir.gitProvider,
            deployProvider: dir.deployProvider || undefined,
            readmeConfig: dir.readmeConfig || undefined,
            domainType: dir.domainType || undefined,
            repoVisibility: dir.repoVisibility || undefined,
            scheduledUpdatesEnabled: dir.scheduledUpdatesEnabled,
            scheduledCadence: dir.scheduledCadence || null,
            communityPrEnabled: dir.communityPrEnabled,
            communityPrAutoClose: dir.communityPrAutoClose,
            comparisonsEnabled: dir.comparisonsEnabled,
            // Quality-gate settings must round-trip: a Work that opted into
            // 'warn'/'required' or curated checkDefaults must not silently
            // fall back to 'off'/none on the imported side.
            checkDefaults: Array.isArray(dir.checkDefaults) ? dir.checkDefaults : undefined,
            checksPolicy: dir.checksPolicy || undefined,
            maxGateAttempts:
                typeof dir.maxGateAttempts === 'number' ? dir.maxGateAttempts : undefined,
            members: members.map((m) => ({
                userId: m.userId,
                role: m.role,
            })),
            customDomains: customDomains.map((cd) => ({
                domain: cd.domain,
                environment: cd.environment,
                verified: cd.verified,
                provider: cd.provider || undefined,
            })),
            workPlugins: workPlugins.map((dp) => {
                const exported: any = {
                    pluginId: dp.pluginId,
                    enabled: dp.enabled,
                    activeCapabilities: getActiveCapabilities(dp),
                    settings: dp.settings || {},
                    priority: dp.priority,
                };
                if (includeSecrets && dp.secretSettings) {
                    // Never export real secrets — only masked representations
                    exported.secretSettings = maskSecretSettings(dp.secretSettings);
                }
                return exported;
            }),
            advancedPrompts,
            schedule,
            siteConfig: repoData.siteConfig,
            markdownTemplate: repoData.markdownTemplate,
            items: repoData.items,
            categories: repoData.categories,
            tags: repoData.tags,
            collections: repoData.collections,
            comparisons: repoData.comparisons,
        };
    }

    /**
     * The per-Work content walk, as a public seam.
     *
     * Added by AW-22 so the workspace backup can write each Work's items,
     * categories, tags, collections and comparisons into its archive without
     * a second implementation of "read a Work's items out of its data repo".
     * This is a one-line delegation to the private walk the account export
     * has always used: there is exactly one clone-or-pull, one
     * `DataRepository` read and one failure policy (a repo that will not
     * clone yields empty content and logs, it does not throw), and both
     * callers get the same answer.
     *
     * Deliberately additive — `exportAccountData` and `exportWork` are
     * untouched, so `GET /api/account/export` returns exactly what it
     * returned before.
     */
    async readWorkRepoContent(work: any): Promise<WorkRepoContent> {
        return this.fetchWorkRepoData(work);
    }

    /**
     * The same walk, given a Work ID rather than a Work.
     *
     * `fetchWorkRepoData` resolves the repository coordinates through
     * `Work.getRepoOwner()` and `Work.getDataRepo()` — instance methods on
     * the entity prototype, which consult `sourceRepository.relatedRepositories`
     * and fall back to `owner` / `user.username` and the slug-derived default.
     * A caller holding only `{ id, slug }` therefore cannot use
     * {@link readWorkRepoContent}: the `TypeError` lands inside that method's
     * own try/catch, which logs a warning and returns EMPTY content, so the
     * caller sees a successful read of nothing. That is how the AW-22
     * archive came to write `data/works/content/<slug>/*.jsonl` as zero-line
     * files for every Work while reporting the domain complete.
     *
     * So the entity is loaded here, where the repository is, and `null`
     * means "no such Work" rather than "this Work has no content" — a
     * distinction the caller needs in order to report a gap.
     */
    async readWorkRepoContentById(workId: string): Promise<WorkRepoContent | null> {
        const work = await this.workRepository.findById(workId);
        if (!work) {
            return null;
        }
        return this.fetchWorkRepoData(work);
    }

    private async fetchWorkRepoData(
        dir: any,
        unread: ExportUnreadParts = new ExportUnreadParts(),
    ): Promise<{
        items: ExportedWorkItem[];
        categories: ExportedWorkCategory[];
        tags: ExportedWorkTag[];
        collections: ExportedWorkCollection[];
        siteConfig?: Record<string, any>;
        comparisons: ExportedComparison[];
        markdownTemplate?: ExportedMarkdownTemplate;
    }> {
        const empty = {
            items: [],
            categories: [],
            tags: [],
            collections: [],
            siteConfig: undefined,
            comparisons: [],
            markdownTemplate: undefined,
        };

        try {
            const repoOwner = dir.getRepoOwner();
            const dataRepo = dir.getDataRepo();
            const userId = dir.user?.id || dir.userId;

            const content = await readForPage({
                git: this.gitFacade,
                copy: { owner: repoOwner, repo: dataRepo },
                options: { userId, providerId: dir.gitProvider },
                read: (dest) => this.readCheckout(dir, dest, unread),
            });
            return content ?? empty;
        } catch (error) {
            this.logger.warn(
                `Failed to fetch repo data for work "${dir.slug}": ${error instanceof Error ? error.message : String(error)}`,
            );
            if (hasRepositoryRole(dir, 'data')) {
                unread.exportedWithout(
                    `Work ${dir.slug}`,
                    'its content',
                    workPart(dir.slug, 'content'),
                );
            }
            return empty;
        }
    }

    /** The content in the checkout `dest`, or null when it holds none of the Work's data. */
    private async readCheckout(
        dir: any,
        dest: string,
        unread: ExportUnreadParts,
    ): Promise<WorkRepoContent | null> {
        const data = await DataRepository.create(dest);
        if (await data.holdsNoWorkData()) {
            if (hasRepositoryRole(dir, 'data')) {
                unread.foundEmptyRepository(dir.slug);
            }
            return null;
        }
        const owner = `Work ${dir.slug}`;
        const readPart = <T>(reading: Promise<T>, fallback: T, part: string, place?: UnreadPlace) =>
            unread.readOr(missingFileIsEmpty(reading, fallback), fallback, owner, part, place);

        const [items, categories, tags, collections, siteConfig, comparisons, mdTemplate] =
            await Promise.all([
                readPart(data.getItems(), [], 'its items', workPart(dir.slug, 'items')),
                readPart(
                    data.getCategories(),
                    [],
                    'its categories',
                    workPart(dir.slug, 'categories'),
                ),
                readPart(data.getTags(), [], 'its tags', workPart(dir.slug, 'tags')),
                readPart(
                    data.getCollections(),
                    [],
                    'its collections',
                    workPart(dir.slug, 'collections'),
                ),
                readPart(data.getConfig(), null, 'its settings', workPart(dir.slug, 'siteConfig')),
                readPart(
                    data.getComparisons(),
                    [],
                    'its comparisons',
                    workPart(dir.slug, 'comparisons'),
                ),
                readPart(
                    data.readMarkdownTemplate(),
                    null,
                    'its Markdown template',
                    workPart(dir.slug, 'markdownTemplate'),
                ),
            ]);

        // Build comparisons with markdown
        const exportedComparisons: ExportedComparison[] = [];
        for (const comp of comparisons) {
            const md = await readPart(
                data.getComparisonMarkdown(comp.slug),
                undefined,
                `the text of its comparison ${comp.slug}`,
                { section: 'comparisons', workSlug: dir.slug, slug: comp.slug },
            );
            exportedComparisons.push({ ...comp, markdown: md } as ExportedComparison);
        }
        if (await data.holdsNoWorkData()) {
            throw new Error(
                `the checkout of ${dir.getRepoOwner()}/${dir.getDataRepo()} was removed while it was read`,
            );
        }

        return {
            items: items as ExportedWorkItem[],
            categories: categories as ExportedWorkCategory[],
            tags: tags as ExportedWorkTag[],
            collections: collections as ExportedWorkCollection[],
            siteConfig: siteConfig || undefined,
            comparisons: exportedComparisons,
            markdownTemplate:
                mdTemplate && (mdTemplate.header || mdTemplate.footer) ? mdTemplate : undefined,
        };
    }
}

/** Where one part of a Work's content sits, for a copy made before to keep its own. */
function workPart(slug: string, field: WorkContentPart): UnreadPlace {
    return { section: 'works', slug, field };
}

/** A missing file is a part the Work does not have, not one that could not be read. */
async function missingFileIsEmpty<T>(reading: Promise<T>, fallback: T): Promise<T> {
    try {
        return await reading;
    } catch (err) {
        if ((err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
            return fallback;
        }
        throw err;
    }
}
