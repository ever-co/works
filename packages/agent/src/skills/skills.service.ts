import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    InternalServerErrorException,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import {
    deriveSkillCardState,
    normalizeSkillTags,
    SKILL_REVIEW_STATE_PROPOSED,
    type SkillCardState,
} from '@ever-works/contracts';
import type { Skill, SkillFrontmatter, SkillOwnerType } from '../entities/skill.entity';
import { SkillRepository, type ListSkillsFilter } from '../database/repositories/skill.repository';
import type { OwnershipScope } from '../database/ownership-scope';
import {
    SkillBindingRepository,
    type ResolvedSkill,
} from '../database/repositories/skill-binding.repository';
import type { SkillBinding, SkillBindingTargetType } from '../entities/skill-binding.entity';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { assertNoSecrets } from '../utils/secret-scan';
import { assertNoInjectionTokens } from '../utils/content-policy';
import { isUniqueConstraintError } from '../utils/db-error.utils';
import { findFreeSlug } from '../utils/free-slug';
import { hasLetterOrDigit, slugifyOrHash, slugifyText } from '../utils/text.utils';
import { newDraftMark } from './skill-capture-mark';
import type { SkillDraft } from './skill-capture-draft';
import { hashCatalogContent } from './catalog-update';
import { normalizeInvocationSlug } from './skill-invocation';
import { skillBadRequest, skillConflict } from './skill-refusals';
import { AgentRepository } from '../database/repositories/agent.repository';
import { WorkRepository } from '../database/repositories/work.repository';
import { WorkProposalRepository } from '../user-research/work-proposal.repository';
import { Mission } from '../entities/mission.entity';
// Grant-aware skill activation (audit item G12). Both are leaf modules
// (token + pure function) so the skills subpath gains no runtime graph.
import { TOOL_GRANT_ENFORCER, type ToolGrantEnforcer } from '../policy/tool-grant.enforcer';
import { filterSkillsByToolGrants } from '../policy/skill-activation';
import { SkillTagRepository } from '../database/repositories/skill-tag.repository';
import { SkillReadinessService } from './skill-readiness.service';

export interface CreateSkillInput {
    ownerType: SkillOwnerType;
    ownerId: string;
    title: string;
    description: string;
    instructionsMd: string;
    frontmatter?: SkillFrontmatter;
    slug?: string;
    version?: string;
    /** Optional slash command (`plan` or `/plan`); unique per user. */
    invocationSlug?: string | null;
    /** Restored from an export where no person had accepted it yet: no run reads it before that. */
    awaitsReview?: boolean;
}

/** The empty Skill a finished run is written into. */
export interface CreateRunDraftInput {
    ownerType: SkillOwnerType;
    ownerId: string;
    runId: string;
    /** What the person typed, else what the Skill is called until it is written. */
    title: string;
    /** The person typed the title, so the Skill takes its slug from it at once. */
    titleIsTyped: boolean;
}

export interface UpdateSkillInput {
    title?: string;
    description?: string;
    instructionsMd?: string;
    frontmatter?: SkillFrontmatter;
    version?: string;
    /** `null` clears the slash command; a string (re)assigns it. */
    invocationSlug?: string | null;
}

export interface InstallFromCatalogInput {
    catalogProviderId: string;
    catalogSlug: string;
    ownerType: SkillOwnerType;
    ownerId: string;
    /** Pre-fetched catalog entry from `SkillsFacadeService.getEntry`. */
    entry: {
        slug: string;
        title: string;
        description: string;
        frontmatter: SkillFrontmatter;
        body: string;
        version: string;
    };
}

export interface UpdateFromCatalogInput {
    /** The newer catalog entry, from `SkillsFacadeService.getEntry`. */
    entry: InstallFromCatalogInput['entry'];
    /** `contentHash` of the text the person saw when they confirmed: a later edit refuses the update. */
    seenContentHash?: string;
}

export interface CreateBindingInput {
    skillId: string;
    targetType: SkillBindingTargetType;
    targetId?: string | null;
    priority?: number;
    injectIntoAgent?: boolean;
    injectIntoGenerator?: boolean;
    /** For a caller outside a request. Within one, the row belongs to the workspace of the request. */
    workspace?: { tenantId: string | null; organizationId: string | null };
}

/** What a run takes a bound Skill for. A value that is left out stays as it is. */
export interface UpdateBindingInput {
    priority?: number;
    injectIntoAgent?: boolean;
    injectIntoGenerator?: boolean;
}

export interface TargetSkillBindings {
    /** The Skills attached to the target itself. */
    attached: SkillBinding[];
    /** The Skills attached to the whole account, which reach every target. */
    inherited: SkillBinding[];
}

const MAX_BODY_BYTES = 64 * 1024;

/** What the slug starts with when the title has no Latin letter or digit. */
const SKILL_SLUG_PREFIX = 'skill';

/** The account itself has no id in a binding. */
function bindingTargetId(input: CreateBindingInput): string | null {
    if (input.targetType === 'tenant') return null;
    return input.targetId ?? null;
}

function alreadyAttached(): ConflictException {
    return skillConflict('skill_already_attached', 'This Skill is attached there already.');
}

/** The slug a new Skill takes: the one it asks for, else the one its title gives. */
function skillSlugOf(input: { slug?: string; title: string }): string {
    if (input.slug !== undefined && input.slug !== null) {
        return input.slug;
    }
    if (hasLetterOrDigit(input.title)) {
        return slugifyOrHash(input.title, SKILL_SLUG_PREFIX);
    }
    return slugifyText(input.title);
}

/** Skills shelf — the result of the on/off switch. */
export interface SkillSwitchResult {
    id: string;
    cardState: SkillCardState;
    disabledAt: Date | null;
    /** False when the Skill was already in the requested state (idempotent no-op). */
    changed: boolean;
}

/**
 * Skills feature — Phase 9.
 *
 * Owns CRUD + catalog install + bindings management. Mirrors
 * AgentsService/AgentFileService posture: cross-user reads → 404,
 * secret-scan on every body write, 64 KB cap per body, slug
 * uniqueness within (ownerType, ownerId).
 */
@Injectable()
export class SkillsService {
    private readonly logger = new Logger(SkillsService.name);

    constructor(
        private readonly skills: SkillRepository,
        private readonly bindings: SkillBindingRepository,
        @Optional() private readonly activityLog?: ActivityLogService,
        @InjectRepository(Mission)
        private readonly missions?: Repository<Mission>,
        private readonly agents?: AgentRepository,
        private readonly works?: WorkRepository,
        private readonly ideas?: WorkProposalRepository,
        // Grant-aware skill activation (audit item G12). APPENDED LAST +
        // `@Optional()` so every existing positional constructor call
        // keeps working; unbound → activation behaves exactly as before.
        @Optional()
        @Inject(TOOL_GRANT_ENFORCER)
        private readonly toolGrants?: ToolGrantEnforcer,
        // Skills shelf — tag reindex + readiness on every write. APPENDED LAST
        // + `@Optional()` so every existing positional construction keeps
        // working; unbound → writes behave exactly as before.
        @Optional() private readonly skillTags?: SkillTagRepository,
        @Optional() private readonly readiness?: SkillReadinessService,
    ) {}

    // ── Skill CRUD ────────────────────────────────────────────────

    async list(
        userId: string,
        filter: ListSkillsFilter = {},
    ): Promise<{ rows: Skill[]; total: number }> {
        return this.skills.findByUserIdFiltered(userId, filter);
    }

    /**
     * One of the caller's Skills, or 404. `ownershipScope` (the request's
     * active workspace) also 404s a Skill stamped for another workspace;
     * omitted, the lookup is the user-scoped one every existing caller uses.
     */
    async getOne(userId: string, id: string, ownershipScope?: OwnershipScope): Promise<Skill> {
        const skill = await this.skills.findByIdAndUser(id, userId, ownershipScope);
        if (!skill) throw new NotFoundException(`Skill ${id} not found.`);
        return skill;
    }

    /**
     * Whether creating this Skill on the account would be refused because the account already
     * has a Skill with the slug it takes, which an account import counts as skipped. The preview
     * of an account import counts these.
     */
    async isAccountSlugTaken(
        userId: string,
        input: { slug?: string; title: string },
    ): Promise<boolean> {
        const wantedSlug = skillSlugOf(input);
        if (!wantedSlug) {
            return false;
        }
        const slug = await this.findFreeSlugFor(input, wantedSlug, 'tenant', userId);
        return slug === null;
    }

    /** The slug the Skill can take there, or `null` when it is taken. One that was asked for stays. */
    private async findFreeSlugFor(
        input: { slug?: string; title: string },
        slug: string,
        ownerType: SkillOwnerType,
        ownerId: string,
    ): Promise<string | null> {
        const findHolder = async (candidate: string) => {
            const holder = await this.skills.findByOwnerSlug(ownerType, ownerId, candidate);
            return holder && { id: holder.id, name: holder.title };
        };
        const isAskedFor = input.slug !== undefined && input.slug !== null;
        if (isAskedFor) {
            const holder = await findHolder(slug);
            return holder ? null : slug;
        }
        return findFreeSlug({
            name: input.title,
            slug,
            prefix: SKILL_SLUG_PREFIX,
            findEntries: async () => {
                const skills = await this.skills.findTitlesOfOwner(ownerType, ownerId);
                return skills.map(({ id, title }) => ({ id, name: title }));
            },
            findHolder,
        });
    }

    /** The slug a Skill created on the account from this input takes. */
    accountSlugOf(input: { slug?: string; title: string }): string {
        return skillSlugOf(input);
    }

    async create(userId: string, input: CreateSkillInput): Promise<Skill> {
        const wantedSlug = skillSlugOf(input);
        if (!wantedSlug) {
            throw new BadRequestException(
                'Skill title must contain at least one alphanumeric character.',
            );
        }
        assertBody(input.instructionsMd, 'instructionsMd');
        await this.assertOwnedScope(userId, input.ownerType, input.ownerId);

        const slug = await this.findFreeSlugFor(input, wantedSlug, input.ownerType, input.ownerId);
        if (slug === null) {
            throw skillConflict(
                'skill_slug_taken',
                `A Skill with slug "${wantedSlug}" already exists at ${input.ownerType}:${input.ownerId}.`,
            );
        }

        const invocationSlug = await this.resolveInvocationSlugForWrite(
            userId,
            input.invocationSlug,
            null,
        );

        const frontmatter: SkillFrontmatter = input.frontmatter ?? {
            name: slug,
            description: input.description,
        };
        const row: Partial<Skill> = {
            userId,
            ownerType: input.ownerType,
            ownerId: input.ownerId,
            slug,
            title: input.title,
            description: input.description,
            instructionsMd: input.instructionsMd,
            frontmatter,
            contentHash: hashBody(input.instructionsMd),
            version: input.version ?? '1.0.0',
            invocationSlug,
        };
        if (input.awaitsReview) row.reviewState = SKILL_REVIEW_STATE_PROPOSED;
        const created = await this.skills.create(row);
        await this.afterSkillWrite(created);
        return created;
    }

    async update(userId: string, id: string, input: UpdateSkillInput): Promise<Skill> {
        await this.getOne(userId, id);
        const patch: Partial<Skill> = {};
        if (input.title !== undefined) patch.title = input.title;
        if (input.description !== undefined) patch.description = input.description;
        if (input.frontmatter !== undefined) patch.frontmatter = input.frontmatter;
        if (input.version !== undefined) patch.version = input.version;
        if (input.instructionsMd !== undefined) {
            assertBody(input.instructionsMd, 'instructionsMd');
            patch.instructionsMd = input.instructionsMd;
            patch.contentHash = hashBody(input.instructionsMd);
        }
        if (input.invocationSlug !== undefined) {
            patch.invocationSlug = await this.resolveInvocationSlugForWrite(
                userId,
                input.invocationSlug,
                id,
            );
        }
        await this.skills.updateByIdAndUser(id, userId, patch);
        const refreshed = await this.skills.findByIdAndUser(id, userId);
        if (!refreshed) throw new NotFoundException(`Skill ${id} vanished after update.`);
        await this.afterSkillWrite(refreshed);
        return refreshed;
    }

    // ── Skills drafted from a run ─────────────────────────────────

    /**
     * An empty Skill for the text of a run, waiting for a review. No run reads
     * it before a person accepts it.
     */
    async createRunDraft(userId: string, input: CreateRunDraftInput): Promise<Skill> {
        await this.assertOwnedScope(userId, input.ownerType, input.ownerId);
        const slug = await this.runDraftSlug(input);
        return this.skills.create({
            userId,
            ownerType: input.ownerType,
            ownerId: input.ownerId,
            slug,
            title: input.title,
            description: '',
            instructionsMd: '',
            frontmatter: { name: slug, description: '' },
            contentHash: newDraftMark('waiting'),
            version: '1.0.0',
            reviewState: SKILL_REVIEW_STATE_PROPOSED,
            capturedFromRunId: input.runId,
        });
    }

    /**
     * Take over a draft nobody writes any more, under the title and the owner
     * the person asks for now. Returns `null` when somebody else took it over
     * or deleted it in the meantime.
     */
    async restartRunDraft(
        userId: string,
        stranded: Skill,
        input: CreateRunDraftInput,
    ): Promise<Skill | null> {
        await this.assertOwnedScope(userId, input.ownerType, input.ownerId);
        const slug = await this.restartedDraftSlug(stranded, input);
        const asked = {
            ownerType: input.ownerType,
            ownerId: input.ownerId,
            slug,
            title: input.title,
            frontmatter: { name: slug, description: '' },
            contentHash: newDraftMark('waiting'),
        };
        const isTaken = await this.skills.updateUnwrittenDraft(
            stranded.id,
            userId,
            stranded.contentHash,
            asked,
        );
        if (!isTaken) return null;
        return { ...stranded, ...asked };
    }

    /**
     * Write the text of a run into its empty Skill. Returns `null` when the
     * Skill was deleted, taken over or written by a person since `mark` was
     * read: their version stays.
     */
    async fillRunDraft(
        userId: string,
        id: string,
        mark: string,
        draft: SkillDraft,
    ): Promise<Skill | null> {
        assertBody(draft.body, 'instructionsMd');
        const empty = await this.skills.findByIdAndUser(id, userId);
        if (!empty) return null;
        const slug = await this.writtenDraftSlug(empty, draft.title);
        const typedDescription = empty.description;
        const description = typedDescription || draft.description;
        const written = await this.skills.updateUnwrittenDraft(id, userId, mark, {
            slug,
            title: draft.title,
            description,
            instructionsMd: draft.body,
            frontmatter: { name: slug, description, tags: draft.tags },
            contentHash: hashBody(draft.body),
        });
        if (!written) return null;
        const skill = await this.skills.findByIdAndUser(id, userId);
        if (!skill) return null;
        await this.afterSkillWrite(skill);
        return skill;
    }

    /** A person read the draft: from now on every run it is attached to reads it. */
    async acceptRunDraft(userId: string, skill: Skill): Promise<Skill> {
        await this.skills.updateByIdAndUser(skill.id, userId, { reviewState: null });
        await this.logActivity({
            userId,
            skillId: skill.id,
            actionType: ActivityActionType.SKILL_ENABLED,
        });
        await this.refreshReadiness(userId, skill.id);
        return this.getOne(userId, skill.id);
    }

    private async runDraftSlug(input: CreateRunDraftInput): Promise<string> {
        const ownSlug = `run-${input.runId.slice(0, 8)}`;
        if (!input.titleIsTyped) return ownSlug;
        return this.titleSlugOr(ownSlug, input.title, input.ownerType, input.ownerId);
    }

    /** Asked for the same again, the draft keeps its slug: only the draft itself has it. */
    private async restartedDraftSlug(stranded: Skill, input: CreateRunDraftInput): Promise<string> {
        const hasSameOwner =
            stranded.ownerType === input.ownerType && stranded.ownerId === input.ownerId;
        const isSameRequest = hasSameOwner && stranded.title === input.title;
        if (isSameRequest) return stranded.slug;
        return this.runDraftSlug(input);
    }

    private async writtenDraftSlug(empty: Skill, title: string): Promise<string> {
        if (empty.title === title) return empty.slug;
        return this.titleSlugOr(empty.slug, title, empty.ownerType, empty.ownerId);
    }

    /** The slug the title gives, or `fallback` when another Skill there has it. */
    private async titleSlugOr(
        fallback: string,
        title: string,
        ownerType: SkillOwnerType,
        ownerId: string,
    ): Promise<string> {
        const wantedSlug = skillSlugOf({ title });
        if (!wantedSlug) return fallback;
        const slug = await this.findFreeSlugFor({ title }, wantedSlug, ownerType, ownerId);
        return slug ?? fallback;
    }

    async remove(userId: string, id: string): Promise<{ deleted: true }> {
        await this.getOne(userId, id);
        // FK CASCADE on skill_bindings.skillId handles the binding rows.
        await this.skills.deleteByIdAndUser(id, userId);
        return { deleted: true };
    }

    async installFromCatalog(userId: string, input: InstallFromCatalogInput): Promise<Skill> {
        assertBody(input.entry.body, 'catalog body');
        await this.assertOwnedScope(userId, input.ownerType, input.ownerId);
        const conflict = await this.skills.findByOwnerSlug(
            input.ownerType,
            input.ownerId,
            input.entry.slug,
        );
        if (conflict) {
            throw new ConflictException(
                `Catalog skill "${input.entry.slug}" is already installed at ${input.ownerType}:${input.ownerId}.`,
            );
        }
        const created = await this.skills.create({
            userId,
            ownerType: input.ownerType,
            ownerId: input.ownerId,
            slug: input.entry.slug,
            title: input.entry.title,
            description: input.entry.description,
            frontmatter: input.entry.frontmatter,
            instructionsMd: input.entry.body,
            contentHash: hashBody(input.entry.body),
            sourceCatalogSlug: input.entry.slug,
            sourceCatalogVersion: input.entry.version,
            sourceContentHash: hashCatalogContent(input.entry),
            sourcePath: input.catalogProviderId,
            version: input.entry.version,
        });

        await this.logActivity({
            userId,
            skillId: created.id,
            actionType: ActivityActionType.SKILL_INSTALLED,
        });
        await this.afterSkillWrite(created);
        return created;
    }

    /**
     * Replaces what the catalog wrote in an installed Skill by its newer version. What the person
     * attached it to, its command, its files and its switch stay.
     */
    async updateFromCatalog(
        userId: string,
        id: string,
        input: UpdateFromCatalogInput,
    ): Promise<Skill> {
        const { entry, seenContentHash } = input;
        assertBody(entry.body, 'catalog body');
        const skill = await this.getOne(userId, id);
        const isEditedMeanwhile =
            seenContentHash !== undefined && seenContentHash !== skill.contentHash;
        if (isEditedMeanwhile) {
            throw skillConflict(
                'skill_changed_meanwhile',
                'This Skill was changed in the meantime. Reload the page, then update it.',
            );
        }
        await this.skills.updateByIdAndUser(id, userId, {
            title: entry.title,
            description: entry.description,
            frontmatter: entry.frontmatter,
            instructionsMd: entry.body,
            contentHash: hashBody(entry.body),
            version: entry.version,
            sourceCatalogVersion: entry.version,
            sourceContentHash: hashCatalogContent(entry),
        });
        const updated = await this.getOne(userId, id);
        await this.logActivity({
            userId,
            skillId: id,
            actionType: ActivityActionType.SKILL_UPDATED,
            summary: `Updated the skill “${updated.title}” to version ${entry.version}`,
            details: { skillName: updated.title, version: entry.version },
        });
        await this.afterSkillWrite(updated);
        return updated;
    }

    // ── Bindings CRUD ─────────────────────────────────────────────

    async listBindings(userId: string, skillId: string): Promise<SkillBinding[]> {
        await this.getOne(userId, skillId);
        // Security: forward userId so the repository scopes the lookup to the
        // owner in the WHERE clause (defense-in-depth vs. cross-user IDOR).
        return this.bindings.findBySkillId(skillId, userId);
    }

    /** The Skills the caller attached to one target, or 404 when the target is not theirs. */
    async listTargetBindings(
        userId: string,
        targetType: SkillBindingTargetType,
        targetId?: string,
    ): Promise<TargetSkillBindings> {
        if (targetType === 'tenant') {
            const attached = await this.bindings.findByTargetAndUser(userId, 'tenant', null);
            return { attached, inherited: [] };
        }
        if (!targetId) {
            throw new BadRequestException(`targetId is required when targetType=${targetType}.`);
        }
        await this.assertOwnedScope(userId, targetType, targetId);
        const [attached, inherited] = await Promise.all([
            this.bindings.findByTargetAndUser(userId, targetType, targetId),
            this.bindings.findByTargetAndUser(userId, 'tenant', null),
        ]);
        return { attached, inherited };
    }

    async createBinding(userId: string, input: CreateBindingInput): Promise<SkillBinding> {
        await this.getOne(userId, input.skillId);
        if (input.targetType !== 'tenant' && !input.targetId) {
            throw new BadRequestException(
                `targetId is required when targetType=${input.targetType}.`,
            );
        }
        await this.assertOwnedScope(userId, input.targetType, input.targetId ?? userId);
        const targetId = bindingTargetId(input);
        const existing = await this.bindings.findBySkillId(input.skillId, userId);
        const isAttached = existing.some(
            (row) => row.targetType === input.targetType && (row.targetId ?? null) === targetId,
        );
        if (isAttached) throw alreadyAttached();
        const binding = await this.insertBinding({
            skillId: input.skillId,
            targetType: input.targetType,
            targetId,
            userId,
            priority: input.priority ?? 100,
            injectIntoAgent: input.injectIntoAgent ?? true,
            injectIntoGenerator: input.injectIntoGenerator ?? false,
            ...input.workspace,
        });

        await this.logActivity({
            userId,
            skillId: input.skillId,
            actionType: ActivityActionType.SKILL_ATTACHED_TO_AGENT,
        });
        await this.refreshReadiness(userId, input.skillId);
        return binding;
    }

    /** Two clicks at once both pass the look before; the unique index then stops the second one. */
    private async insertBinding(row: Partial<SkillBinding>): Promise<SkillBinding> {
        try {
            return await this.bindings.create(row);
        } catch (error) {
            if (isUniqueConstraintError(error)) throw alreadyAttached();
            throw error;
        }
    }

    async updateBinding(
        userId: string,
        bindingId: string,
        input: UpdateBindingInput,
    ): Promise<SkillBinding> {
        const binding = await this.bindings.findByIdAndUser(bindingId, userId);
        if (!binding) throw new NotFoundException(`Skill binding ${bindingId} not found.`);
        const patch: UpdateBindingInput = {};
        if (input.priority !== undefined) patch.priority = input.priority;
        if (input.injectIntoAgent !== undefined) patch.injectIntoAgent = input.injectIntoAgent;
        if (input.injectIntoGenerator !== undefined) {
            patch.injectIntoGenerator = input.injectIntoGenerator;
        }
        if (Object.keys(patch).length === 0) return binding;
        await this.bindings.updateByIdAndUser(bindingId, userId, patch);
        await this.refreshReadiness(userId, binding.skillId);
        return Object.assign(binding, patch);
    }

    async removeBinding(userId: string, bindingId: string): Promise<{ deleted: true }> {
        const binding = await this.bindings.findByIdAndUser(bindingId, userId);
        if (!binding) throw new NotFoundException(`Skill binding ${bindingId} not found.`);
        // Security: ownership-scoped delete — userId is enforced in the WHERE
        // clause so a TOCTOU gap after the guard above cannot delete another
        // user's binding (cross-user IDOR).
        await this.bindings.deleteByIdAndUser(bindingId, userId);
        await this.refreshReadiness(userId, binding.skillId);
        return { deleted: true };
    }

    // ── Skills shelf: the on/off switch ───────────────────────────

    /**
     * Switch a Skill back on. Idempotent — an already-on Skill succeeds and
     * changes nothing. Bindings are never read or written: the switch lives
     * on the Skill, and `resolveActive` honours it.
     */
    async enable(
        userId: string,
        id: string,
        ownershipScope?: OwnershipScope,
    ): Promise<SkillSwitchResult> {
        return this.setSwitch(userId, id, true, ownershipScope);
    }

    /**
     * Switch a Skill off for every run assembled from now on, at every scope.
     * Idempotent. A run already executing keeps the context it was admitted
     * with. Bindings are never touched, so switching it back on restores
     * exactly the previous behaviour.
     */
    async disable(
        userId: string,
        id: string,
        ownershipScope?: OwnershipScope,
    ): Promise<SkillSwitchResult> {
        return this.setSwitch(userId, id, false, ownershipScope);
    }

    private async setSwitch(
        userId: string,
        id: string,
        on: boolean,
        ownershipScope?: OwnershipScope,
    ): Promise<SkillSwitchResult> {
        // The workspace check happens here, before any write: a Skill from
        // another workspace is not found. Its scope stamp never changes, so
        // the id + user WHERE below cannot then reach a different workspace.
        const skill = await this.getOne(userId, id, ownershipScope);
        const alreadyInState = on ? !skill.disabledAt : !!skill.disabledAt;
        if (alreadyInState) {
            return {
                id,
                cardState: deriveSkillCardState(skill),
                disabledAt: skill.disabledAt ?? null,
                changed: false,
            };
        }
        const disabledAt = on ? null : new Date();
        // Ownership in the WHERE clause, never `updateById`.
        await this.skills.updateByIdAndUser(id, userId, { disabledAt });
        await this.logActivity({
            userId,
            skillId: id,
            actionType: on ? ActivityActionType.SKILL_ENABLED : ActivityActionType.SKILL_DISABLED,
        });
        return {
            id,
            cardState: deriveSkillCardState({ ...skill, disabledAt }),
            disabledAt,
            changed: true,
        };
    }

    /**
     * Which Skills apply to this Agent right now?
     *
     * Grant-aware since audit item G12: a Skill whose frontmatter declares
     * `allowedTools` and whose EVERY declared tool is refused by the
     * effective tool-grant matrix is dropped here, not injected and then
     * ignored. Skills that declare no tools are untouched, and an install
     * with no grant rows (or no enforcer wired) resolves exactly as it did
     * before the matrix existed.
     */
    async resolveActiveForAgent(
        userId: string,
        agentId: string,
        workId?: string,
        missionId?: string,
        ideaId?: string,
    ): Promise<ResolvedSkill[]> {
        const resolved = await this.bindings.resolveActive({
            userId,
            agentId,
            workId,
            missionId,
            ideaId,
            forAgentRun: true,
        });
        if (!this.toolGrants || resolved.length === 0) return resolved;

        let grants;
        try {
            grants = await this.toolGrants.resolve({
                userId,
                agentId,
                workId: workId ?? null,
            });
        } catch (err) {
            // A failed policy read must never silently strip an Agent of
            // its Skills — degrade to "everything active" and say so.
            this.logger.warn(
                `Tool-grant resolution failed during skill activation for agent ${agentId}; all bound skills stay active: ${err}`,
            );
            return resolved;
        }

        const { active } = filterSkillsByToolGrants(
            resolved.map((row) => ({
                slug: row.skill.slug,
                allowedTools: row.skill.frontmatter?.allowedTools ?? null,
                row,
            })),
            grants,
        );
        return active.map((entry) => entry.row);
    }

    // ── Invocation slugs (slash commands) ─────────────────────────

    /** The user's skills that carry an invocation slug (composer autocomplete). */
    async listInvocable(userId: string): Promise<Skill[]> {
        return this.skills.findInvocableByUser(userId);
    }

    // NOTE: resolving a message's leading `/slug` at RUN time lives in
    // `AgentRunService` (parseSlashInvocation + the user-scoped
    // `SkillRepository.findByUserAndInvocationSlug`), not here — one
    // resolution path, so the popup, the parser and the injection
    // cannot drift apart.

    /**
     * Normalize + validate an invocation slug and enforce per-user
     * uniqueness (409 naming the conflicting skill). `excludeSkillId`
     * lets an update keep its own slug.
     */
    private async resolveInvocationSlugForWrite(
        userId: string,
        raw: string | null | undefined,
        excludeSkillId: string | null,
    ): Promise<string | null> {
        if (raw === undefined || raw === null || raw.trim() === '') return null;
        const normalized = normalizeInvocationSlug(raw);
        if (!normalized) {
            throw skillBadRequest(
                'skill_command_invalid',
                'invocationSlug must be lowercase letters, digits and hyphens, starting with a letter or digit (max 64 chars).',
            );
        }
        const conflict = await this.skills.findByUserAndInvocationSlug(userId, normalized);
        if (conflict && conflict.id !== excludeSkillId) {
            throw skillConflict(
                'skill_command_taken',
                `Invocation slug "/${normalized}" is already used by skill "${conflict.title}".`,
            );
        }
        return normalized;
    }

    // ── internals ─────────────────────────────────────────────────

    /**
     * Skills shelf — after the Skill's own definition was written: re-derive
     * its tag rows from `frontmatter.tags` and recompute its readiness.
     *
     * Best-effort on purpose: the Skill write already succeeded, and failing
     * the request now would report an error for a Skill that exists. A
     * failure is logged and the hourly readiness sweep re-derives both from
     * the definition, so the stored tags converge on what the Skill says.
     */
    private async afterSkillWrite(skill: Skill): Promise<void> {
        if (this.skillTags) {
            try {
                const { tags, dropped } = normalizeSkillTags(skill.frontmatter?.tags);
                await this.skillTags.replaceForSkill(skill.id, skill.userId, tags, {
                    tenantId: skill.tenantId ?? null,
                    organizationId: skill.organizationId ?? null,
                });
                if (dropped.length > 0) {
                    this.logger.debug(
                        `Skill ${skill.id} declares ${tags.length + dropped.length} tags; kept the first ${tags.length}.`,
                    );
                }
            } catch (err) {
                this.logger.warn(`Tag reindex failed for skill ${skill.id}: ${err}`);
            }
        }
        if (this.readiness) {
            try {
                await this.readiness.refreshSkill(skill);
            } catch (err) {
                this.logger.warn(`Readiness refresh failed for skill ${skill.id}: ${err}`);
            }
        }
    }

    /** Skills shelf — recompute readiness after the Skill's reach changed. Best-effort. */
    private async refreshReadiness(userId: string, skillId: string): Promise<void> {
        if (!this.readiness) return;
        try {
            await this.readiness.refresh(userId, skillId);
        } catch (err) {
            this.logger.warn(`Readiness refresh failed for skill ${skillId}: ${err}`);
        }
    }

    private async logActivity(args: {
        userId: string;
        skillId: string;
        actionType: ActivityActionType;
        summary?: string;
        details?: Record<string, string>;
    }): Promise<void> {
        if (!this.activityLog) return;
        try {
            // Post-rebase fix: develop's CreateActivityLogDto dropped
            // `resourceType`/`resourceId` + renamed SUCCESS → COMPLETED.
            await this.activityLog.log({
                userId: args.userId,
                action: args.actionType,
                actionType: args.actionType,
                status: ActivityStatus.COMPLETED,
                summary: args.summary ?? `Skill ${args.skillId} — ${args.actionType}`,
                details: { ...args.details, resourceType: 'skill', resourceId: args.skillId },
            });
        } catch (err) {
            this.logger.warn(`Failed to log activity ${args.actionType}: ${err}`);
        }
    }

    private async assertOwnedScope(
        userId: string,
        ownerType: SkillOwnerType | SkillBindingTargetType,
        ownerId: string,
    ): Promise<void> {
        if (ownerType === 'tenant') {
            if (ownerId !== userId) {
                throw new NotFoundException('Skill target not found.');
            }
            return;
        }

        if (ownerType === 'agent') {
            if (!this.agents) this.throwMissingOwnershipRepository(ownerType);
            const agent = await this.agents.findByIdAndUser(ownerId, userId);
            if (!agent) throw new NotFoundException('Skill target not found.');
            return;
        }

        if (ownerType === 'work') {
            if (!this.works) this.throwMissingOwnershipRepository(ownerType);
            const work = await this.works.findById(ownerId);
            if (!work || work.userId !== userId)
                throw new NotFoundException('Skill target not found.');
            return;
        }

        if (ownerType === 'idea') {
            if (!this.ideas) this.throwMissingOwnershipRepository(ownerType);
            const idea = await this.ideas.findByIdForUser(ownerId, userId);
            if (!idea) throw new NotFoundException('Skill target not found.');
            return;
        }

        if (ownerType === 'mission') {
            if (!this.missions) this.throwMissingOwnershipRepository(ownerType);
            const mission = await this.missions.findOne({ where: { id: ownerId, userId } });
            if (!mission) throw new NotFoundException('Skill target not found.');
        }
    }

    private throwMissingOwnershipRepository(ownerType: Exclude<SkillOwnerType, 'tenant'>): never {
        throw new InternalServerErrorException(
            `Skill ${ownerType} ownership check is unavailable.`,
        );
    }
}

function assertBody(body: string, fieldHint: string): void {
    if (body.length > MAX_BODY_BYTES) {
        throw new BadRequestException(`${fieldHint} exceeds max 64 KB.`);
    }
    assertNoSecrets(body, fieldHint);
    // D11: reject chat-template control tokens (<|im_start|>, [INST], …) in
    // any Skill body — they can hijack the agent's system prompt when the
    // Skill is injected, and are never legitimate in a markdown body. Matters
    // most for `installFromCatalog` (cross-user import) but is safe on every
    // write since no human-authored body contains model control sequences.
    assertNoInjectionTokens(body, fieldHint);
}

function hashBody(body: string): string {
    return createHash('sha256').update(body, 'utf8').digest('hex');
}
