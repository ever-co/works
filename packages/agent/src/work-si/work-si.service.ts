import { WORK_SI_ROUTER, type WorkSiRouter } from '../model-routing/model-route-planner.rules';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { canConfigureDirectoryChat } from '@ever-works/contracts';
import { WorkRepository } from '../database/repositories/work.repository';
import { WorkOwnershipService } from '../services/work-ownership.service';
import { DataGeneratorService } from '../generators/data-generator/data-generator.service';
import type { User } from '../entities/user.entity';
import type { Work } from '../entities/work.entity';
import { SiteRegistry, type Binding } from './bindings';
import { HostedModelGateway } from './gateway';
import { publicEnabled, WorkSiRuntime } from './runtime';
import { ReleaseStore } from './store';
import { Training } from './training';
import { compareSources } from './comparison';
import { invite } from './feedback';
import { record, bad, question } from './evidence';
import { prepareDraft } from './draft';
import { selectionRequest, reviewedPipeline } from './proposals';

@Injectable()
export class WorkSiService {
    private readonly registry = new SiteRegistry();
    private readonly runtime: WorkSiRuntime;
    private readonly training: Training;

    constructor(
        private readonly works: WorkRepository,
        private readonly access: WorkOwnershipService,
        private readonly data: DataGeneratorService,
        private readonly store: ReleaseStore,
        @Inject(WORK_SI_ROUTER) routing: WorkSiRouter,
    ) {
        this.training = new Training(this.registry, store, async (id) =>
            this.directory(await this.works.findByIdForAccess(id)),
        );
        this.runtime = new WorkSiRuntime(
            this.registry,
            store,
            new HostedModelGateway(this.registry),
            async (id) => this.directory(await this.works.findByIdForAccess(id)),
            (id, actor) => this.manager(id, actor),
            routing,
        );
    }

    private directory(work: Work | null) {
        if (!work || !canConfigureDirectoryChat(work.kind, work.websiteTemplateId)) {
            throw new NotFoundException('Directory unavailable.');
        }
        return work;
    }

    configured(work: Work) {
        return Boolean(this.registry.resolve(work));
    }

    availableEndpoint(work: Work) {
        return this.runtime.availableEndpoint(work);
    }

    private async manager(workId: string, actor: string) {
        return this.directory((await this.access.ensureCanManageMembers(workId, actor)).work);
    }

    async status(workId: string, user: User) {
        const work = await this.manager(workId, user.id);
        const binding = this.runtime.binding(work);
        const status = await this.runtime.status(work);
        await this.runtime.checkManager(binding, user.id);
        if (
            status.release &&
            user.id === work.userId &&
            process.env.WORK_SI_FEEDBACK_ENABLED === 'true'
        )
            status.feedbackAvailable = true;
        if (status.release?.public && this.training.available(work, user.id))
            status.trainingAvailable = true;
        return status;
    }

    private async owner(workId: string, user: User) {
        const work = this.directory((await this.access.ensureIsOwner(workId, user.id)).work);
        if (user.id !== work.userId) throw new NotFoundException('Work owner required.');
        return work;
    }

    async trainingView(workId: string, user: User) {
        const view = await this.training.ownerView(await this.owner(workId, user), user.id);
        await this.owner(workId, user);
        return view;
    }

    async trainingDecision(workId: string, user: User, input: unknown) {
        const work = await this.owner(workId, user);
        const result = await this.training.decide(work, user.id, input, async () => {
            await this.owner(workId, user);
        });
        await this.owner(workId, user);
        // Keep the write independent of the status service. Owners can check the first job separately.
        return result.approval && process.env.WORK_SI_TRAINING_STATUS_ENABLED === 'true'
            ? { ...result, progress: null }
            : result;
    }

    trainingMaterial(authorization: string, input: unknown) {
        return this.training.material(authorization, input);
    }

    async preview(workId: string, user: User) {
        const work = await this.manager(workId, user.id);
        const binding = this.runtime.binding(work);
        const items = await this.data.getItems(work, user);
        const { sources, digest } = await this.runtime.preview(binding, items);
        const head = await this.store.read(binding, this.registry.signingKey!);
        const comparison = compareSources(head, sources);
        await this.runtime.checkManager(binding, user.id);
        return { sources, digest, comparison };
    }

    async activate(workId: string, user: User, input: unknown) {
        const work = await this.manager(workId, user.id);
        const binding = this.runtime.binding(work);
        return this.runtime.activate(work, user.id, input, async () => {
            const current = await this.manager(workId, user.id);
            if (this.runtime.binding(current).scope !== binding.scope)
                throw new NotFoundException();
            const items = await this.data.getItems(current, user);
            await this.runtime.checkManager(binding, user.id);
            return items;
        });
    }

    async revoke(workId: string, user: User, input: unknown) {
        return this.runtime.revoke(await this.manager(workId, user.id), user.id, input);
    }

    private async memberRelease(workId: string, user: User) {
        const work = this.directory((await this.access.ensureCanView(workId, user.id)).work);
        const binding = this.runtime.binding(work);
        const { release, revision } = await this.runtime.status(work);
        if (!release) throw new NotFoundException('Work SI is unavailable.');
        const current = await this.currentMemberWork(binding, user.id);
        const global = Boolean(
            release.public &&
            publicEnabled(current, binding) &&
            this.runtime.canConsult(binding, release.profile),
        );
        return {
            binding,
            revision,
            view: {
                releaseId: release.id,
                organizationId: work.organizationId ?? null,
                origin: binding.origin,
                global,
            },
        };
    }

    async consultation(workId: string, user: User) {
        const { view } = await this.memberRelease(workId, user);
        return view;
    }

    private async currentMemberWork(binding: Binding, actor: string) {
        const work = this.directory((await this.access.ensureCanView(binding.workId, actor)).work);
        if (this.runtime.binding(work).scope !== binding.scope) throw new NotFoundException();
        return work;
    }

    private memberCheck(binding: Binding, actor: string, publicOnly = false) {
        return async () => {
            const work = await this.currentMemberWork(binding, actor);
            if (publicOnly && !publicEnabled(work, binding)) throw new NotFoundException();
        };
    }

    async memberQuestion(workId: string, user: User, input: unknown) {
        const fields = record(input, ['target', 'question', 'releaseId']);
        const query = question({ question: fields.question });
        if (
            (fields.target !== 'work' && fields.target !== 'global') ||
            query.question.length > 1000
        )
            throw bad();
        const { binding, view } = await this.memberRelease(workId, user);
        if (fields.releaseId !== view.releaseId || (fields.target === 'global' && !view.global))
            throw bad();
        const recheck = this.memberCheck(binding, user.id, fields.target === 'global');
        const reply =
            fields.target === 'global'
                ? await this.runtime.consult(
                      binding,
                      { question: query.question },
                      view.releaseId,
                      recheck,
                  )
                : await this.runtime.ask(
                      binding,
                      { question: query.question },
                      false,
                      view.releaseId,
                      recheck,
                  );
        return {
            feedback:
                process.env.WORK_SI_FEEDBACK_ENABLED === 'true'
                    ? invite(
                          {
                              key: this.registry.signingKey!,
                              binding: binding.scope,
                              release: view.releaseId,
                          },
                          user.id,
                          fields.target,
                          reply.claims.map((row) => row.source),
                      )
                    : undefined,
            answer: reply.answer,
            claims: reply.claims,
            work_si_release: reply.work_si_release,
        };
    }

    private async feedbackScope(workId: string, user: User, ownerOnly: boolean) {
        if (process.env.WORK_SI_FEEDBACK_ENABLED !== 'true') throw new NotFoundException();
        if (ownerOnly) await this.owner(workId, user);
        const { binding, view, revision } = await this.memberRelease(workId, user);
        const { work, member } = ownerOnly
            ? { work: await this.owner(workId, user), member: null }
            : await this.access.ensureCanView(workId, user.id);
        const current = this.directory(work);
        if (this.runtime.binding(current).scope !== binding.scope) throw new NotFoundException();
        return {
            key: this.registry.signingKey!,
            binding: binding.scope,
            release: view.releaseId,
            revision,
            workId,
            ownerId: current.userId,
            tenantId: current.tenantId ?? null,
            organizationId: current.organizationId ?? null,
            actor: user.id,
            membership: member ? { id: member.id, role: member.role } : null,
        };
    }

    async submitFeedback(workId: string, user: User, input: unknown) {
        const scope = await this.feedbackScope(workId, user, false);
        return this.store.feedback.submit(scope, input);
    }

    async pendingFeedback(workId: string, user: User) {
        const scope = await this.feedbackScope(workId, user, true);
        const reports = await this.store.feedback.pending(scope);
        const current = await this.feedbackScope(workId, user, true);
        if (scope.binding !== current.binding || scope.release !== current.release)
            throw new NotFoundException();
        return { releaseId: scope.release, reports };
    }

    async resolveFeedback(workId: string, user: User, input: unknown) {
        const scope = await this.feedbackScope(workId, user, true);
        return this.store.feedback.resolve(scope, input);
    }

    async ask(workId: string, user: User, input: unknown) {
        const work = this.directory((await this.access.ensureCanView(workId, user.id)).work);
        const binding = this.runtime.binding(work);
        return this.runtime.ask(
            binding,
            input,
            false,
            undefined,
            this.memberCheck(binding, user.id),
        );
    }

    async consult(workId: string, user: User, input: unknown) {
        const work = this.directory((await this.access.ensureCanView(workId, user.id)).work);
        const binding = this.runtime.binding(work);
        return this.runtime.consult(
            binding,
            input,
            undefined,
            this.memberCheck(binding, user.id, true),
        );
    }

    private async reviewScope(workId: string, user: User) {
        const work = this.directory((await this.access.ensureCanEdit(workId, user.id)).work);
        const binding = this.runtime.binding(work);
        const key = this.registry.signingKey!;
        const { release } = await this.store.read(binding, key);
        if (!release) throw new NotFoundException('Work SI is unavailable.');
        return {
            key,
            work,
            binding,
            scope: { binding: binding.scope, actor: user.id, release: release.id },
            profile: release.profile,
        };
    }

    async draft(workId: string, user: User, input: unknown) {
        const { pipeline, source, releaseId } = selectionRequest(input);
        const { key, work, binding, scope, profile } = await this.reviewScope(workId, user);
        if (releaseId !== undefined && releaseId !== scope.release)
            throw new NotFoundException('Work SI release changed.');
        this.runtime.requireCapability(binding, profile, 'directory-draft-v1');
        const items = await this.data.getItems(work, user);
        const evidence = prepareDraft(source, items);
        const recheck = async () => {
            const current = await this.reviewScope(workId, user);
            if (current.scope.binding !== scope.binding || current.scope.release !== scope.release)
                throw new NotFoundException('Work SI release changed.');
        };
        await recheck();
        const result = await this.store.proposals.once(key, scope, evidence, (operation) =>
            reviewedPipeline(
                pipeline,
                (tool) => this.data.generateReviewedItem(workId, user.id, pipeline, tool),
                async (repair) => {
                    await recheck();
                    return this.runtime.draft(binding, source, items, {
                        release: scope.release,
                        operation,
                        repair,
                        recheckAccess: recheck,
                    });
                },
            ),
        );
        await recheck();
        return result;
    }

    async review(workId: string, user: User, input: unknown) {
        const { key, scope } = await this.reviewScope(workId, user);
        return this.store.proposals.decide(key, scope, input);
    }

    async catalogItem(
        workId: string,
        slug: string,
        organizationId: string,
        tenantId: string,
        userId: string,
    ) {
        const work = this.directory(
            (await this.access.ensureCanManageMembers(workId, userId)).work,
        );
        if (work.organizationId !== organizationId || work.tenantId !== tenantId)
            throw new NotFoundException('Public item unavailable.');
        return this.runtime.catalogItem(work, slug);
    }

    publicEvidence(authorization: string, input: unknown) {
        return this.runtime.publicEvidence(authorization, input);
    }

    manifest(origin: string) {
        return this.runtime.manifest(origin);
    }

    visitor(origin: string, input: unknown) {
        return this.runtime.visitor(origin, input);
    }
}
