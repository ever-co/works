import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { withSummaries } from './knowledge';
import { publicationSecond, wrongDateUnit } from './publication-dates';
import { prepareDraft, draftRequest, reviewedDraft } from './draft';
import { WORK_SI_MODEL, type WorkSiActivation, type WorkSiStatus } from '@ever-works/contracts';
import { type Binding, digest, SiteRegistry } from './bindings';
import type { WorkSiViewer } from '../database/repositories/work.repository';
import type { Directory, Publication, deliveryReader } from './directory';
import {
    abstention,
    bad,
    candidate,
    groundedAnswer,
    consultationAnswer,
    missing,
    question,
    record,
    retrieve,
    visitorRequest,
} from './evidence';
import {
    planWorkSi,
    type WorkSiRouter,
    type WorkSchema,
} from '../model-routing/model-route-planner.rules';
import type { ModelGateway } from './gateway';
import { type Head, type ReleaseStore, stale } from './store';

export type { Directory } from './directory';
export type DirectoryLoader = (workId: string) => Promise<Directory | null>;
type RecheckAccess = () => Promise<void>;
type ViewerCheck = () => Promise<{ viewer: WorkSiViewer; confirm: () => void }>;
interface DeliveryAccess {
    viewer?: ViewerCheck;
    editor?: RecheckAccess;
}

function validSelection(value: unknown): value is string[] {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length <= 2000 &&
        new Set(value).size === value.length &&
        value.every((slug) => typeof slug === 'string' && slug.length <= 120)
    );
}

function activated(input: unknown): WorkSiActivation {
    const { profile, revision, digest, slugs } = record(input, [
        'profile',
        'revision',
        'digest',
        'slugs',
    ]);
    if (
        typeof revision !== 'number' ||
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        typeof profile !== 'string' ||
        typeof digest !== 'string' ||
        !validSelection(slugs)
    )
        throw bad();
    return { profile, revision, digest, slugs };
}

export function publicEnabled(work: Directory, binding: Binding) {
    const config = work.configCache as { aiChat?: Record<string, unknown> } | null;
    const chat = config?.aiChat;
    return (
        chat?.enabled === true &&
        chat.connection === 'work-si' &&
        chat.endpoint === binding.endpoint
    );
}

/** All trusted identities are resolved outside the visitor payload. */
export class WorkSiRuntime {
    private readonly load: ReturnType<typeof deliveryReader>;

    constructor(
        readonly registry: SiteRegistry,
        private readonly store: Pick<ReleaseStore, 'read' | 'publish' | 'reserve' | 'knowledge'>,
        private readonly gateway: ModelGateway,
        load: ReturnType<typeof deliveryReader>,
        private readonly loadManager: (workId: string, actor: string) => Promise<Directory>,
        private readonly routing: WorkSiRouter = { planWorkSi },
    ) {
        this.load = load;
    }

    private supportedProfile(binding: Binding, profileId: string, schema: WorkSchema) {
        const profile = binding.profiles.find((item) => item.id === profileId);
        if (
            profile &&
            this.routing.planWorkSi({ payer: binding.payer, policy: profile.workPolicy, schema })
        ) {
            return profile;
        }
    }

    requireCapability(binding: Binding, profileId: string, schema: WorkSchema) {
        if (!this.supportedProfile(binding, profileId, schema)) {
            throw new ServiceUnavailableException(
                'The assigned model and payer do not support this operation.',
            );
        }
    }

    canConsult(binding: Binding, profileId: string) {
        const profile = this.supportedProfile(binding, profileId, 'public-evidence-v1');
        return Boolean(profile && this.registry.dispatchGrant(binding, profile, true));
    }

    binding(work: Directory) {
        const binding = this.registry.resolve(work);
        if (!binding || work.pausedAt) throw missing();
        return binding;
    }

    // A membership can change during a knowledge read without changing the Work's owner or epoch.
    async checkManager(binding: Binding, actor: string) {
        const work = await this.loadManager(binding.workId, actor);
        if (this.binding(work).scope !== binding.scope) throw missing();
    }

    private head(binding: Binding) {
        return this.store.read(binding, this.registry.signingKey!);
    }

    async preview(binding: Binding, items: unknown[]) {
        const base = candidate(binding.scope, items);
        const knowledge = await this.store.knowledge(binding);
        const sources = withSummaries(base.sources, knowledge, binding.knowledge);
        // Bind metadata-only changes to the approval without disclosing internal KB fields.
        const visible = new Set(sources.map((source) => source.slug));
        const active = knowledge.filter((row) => visible.has(row.slug));
        const proof = active.length ? [digest(active)] : [];
        return { sources, digest: digest([binding.scope, sources, ...proof]), knowledge: active };
    }

    async availableEndpoint(work: Directory) {
        const binding = this.registry.resolve(work);
        if (!binding || work.pausedAt) return undefined;
        const { release } = await this.head(binding);
        return release ? binding.endpoint : undefined;
    }

    async status(work: Directory): Promise<WorkSiStatus> {
        const binding = this.binding(work);
        const { revision, release, calls } = await this.head(binding);
        return {
            revision,
            origin: binding.origin,
            discoverable: binding.discoverable,
            model: WORK_SI_MODEL,
            profiles: binding.profiles.map(({ id, label }) => ({ id, label })),
            requestLimit: binding.limit,
            release: release && {
                id: release.id,
                profile: release.profile,
                sourceCount: release.sources.length,
                activatedAt: release.activatedAt,
                remaining: Math.max(0, binding.limit - calls),
                public: publicEnabled(work, binding),
            },
        };
    }

    private async readyDeployment(
        binding: Binding,
        profile: Binding['profiles'][number],
        operation: string,
    ) {
        const deployment = await this.gateway.provision(profile, binding.workId, operation);
        if (deployment.status === 'pending') return undefined;
        if (deployment.status !== 'ready')
            throw new ServiceUnavailableException('Model provisioning failed.');
        const probe = await this.gateway.inspect(profile, deployment.id);
        if (probe.status !== 'ready') throw new ConflictException('Model is not ready.');
        return deployment;
    }

    private async revalidatePublication(
        binding: Binding,
        request: WorkSiActivation,
        loadItems: () => Promise<unknown[]>,
        selected: Set<string>,
        actor: string,
    ) {
        const fresh = await this.preview(binding, await loadItems());
        if (fresh.digest !== request.digest) throw stale();
        await this.checkManager(binding, actor);
        const active = fresh.knowledge.filter((row) => selected.has(row.slug));
        return active.length ? { knowledgeDigest: digest(active) } : {};
    }

    async activate(
        work: Directory,
        actor: string,
        input: unknown,
        loadItems: () => Promise<unknown[]>,
    ) {
        const binding = this.binding(work);
        const request = activated(input);
        const profile = binding.profiles.find((row) => row.id === request.profile);
        if (!profile || !this.registry.token(profile)) throw missing();
        this.requireCapability(binding, profile.id, 'directory-answer-v1');
        const operation = digest([
            binding.scope,
            actor,
            request.revision,
            request.digest,
            request.profile,
            [...request.slugs].sort(),
        ]);
        const current = await this.head(binding);
        if (current.release?.operation === operation) {
            await this.checkManager(binding, actor);
            return { status: 'ready' as const, id: current.release.id };
        }
        if (request.revision !== current.revision) throw stale();
        if (
            binding.knowledge?.some(
                (grant) =>
                    !publicationSecond(grant.expiresAt) ||
                    (grant.correctedAt !== undefined && !publicationSecond(grant.correctedAt)),
            )
        )
            throw wrongDateUnit();
        const preview = await this.preview(binding, await loadItems());
        if (preview.digest !== request.digest) throw stale();
        const selected = new Set(request.slugs);
        const sources = preview.sources.filter((source) => selected.has(source.slug));
        if (sources.length !== selected.size) throw bad();
        await this.checkManager(binding, actor);
        const deployment = await this.readyDeployment(binding, profile, operation);
        if (!deployment) {
            await this.checkManager(binding, actor);
            return { status: 'pending' as const };
        }
        const knowledge = await this.revalidatePublication(
            binding,
            request,
            loadItems,
            selected,
            actor,
        );
        const id = randomUUID();
        await this.store.publish(binding, this.registry.signingKey!, current.revision, {
            id,
            scope: binding.scope,
            profile: profile.id,
            operation,
            sources,
            ...knowledge,
            approvedBy: actor,
            deployment: deployment.id,
            activatedAt: new Date().toISOString(),
        });
        return { status: 'ready' as const, id };
    }

    async revoke(work: Directory, actor: string, input: unknown) {
        const { revision } = record(input, ['revision']);
        const binding = this.registry.resolve(work);
        if (!binding) throw missing();
        const head = await this.head(binding);
        if (head.revision !== revision || !head.release) throw stale();
        // A manager can still withdraw a paused Work's release.
        const current = await this.loadManager(binding.workId, actor);
        if (this.registry.resolve(current)?.scope !== binding.scope) throw missing();
        await this.store.publish(binding, this.registry.signingKey!, head.revision);
        return { status: 'revoked' as const };
    }

    private async current(binding: Binding, visitor: boolean, publication: Publication) {
        const work = await this.load(binding.workId, publication);
        if (!work || this.binding(work).scope !== binding.scope) throw missing();
        if (visitor && !publicEnabled(work, binding)) throw missing();
        return work;
    }

    private dispatchGuard(binding: Binding, head: Head, schema: WorkSchema) {
        const profile = binding.profiles.find((row) => row.id === head.release?.profile);
        if (!profile) throw missing();
        const delegated = schema === 'public-evidence-v1';
        const grant = this.registry.dispatchGrant(binding, profile, delegated);
        if (!grant) throw missing();
        return () => {
            this.requireCapability(binding, profile.id, schema);
            if (this.registry.dispatchGrant(binding, profile, delegated) !== grant) throw missing();
        };
    }

    private async noEvidence(
        binding: Binding,
        head: Head,
        schema: WorkSchema,
        visitor: boolean,
        recheckAccess?: ViewerCheck,
    ) {
        if (!head.release) throw missing();
        const recheck = this.dispatchGuard(binding, head, schema);
        await this.checkRelease(binding, head, visitor, recheckAccess);
        recheck();
        return abstention(head.release.id);
    }

    private async dispatch<T>(
        binding: Binding,
        head: Head,
        schema: WorkSchema,
        visitor: boolean,
        access: DeliveryAccess,
        send: () => Promise<T>,
    ) {
        const recheck = this.dispatchGuard(binding, head, schema);
        if (access.viewer) await this.currentViewer(binding, visitor, head.revision, access.viewer);
        else await this.current(binding, visitor, undefined);
        if (access.editor) await access.editor();
        recheck();
        await this.store.reserve(binding, head.revision);
        // A withdrawal during admission blocks dispatch but keeps the already reserved slot.
        await this.verifyDelivery(binding, head, visitor, access.viewer);
        if (access.editor) await access.editor();
        recheck();
        const reply = await send();
        await this.checkRelease(binding, head, visitor, access.viewer);
        if (access.editor) await access.editor();
        recheck();
        return reply;
    }

    private async checkRelease(
        binding: Binding,
        head: Head,
        visitor: boolean,
        check?: ViewerCheck,
    ) {
        await this.current(binding, visitor, undefined);
        return this.verifyDelivery(binding, head, visitor, check);
    }

    private async verifyDelivery(
        binding: Binding,
        head: Head,
        visitor: boolean,
        check?: ViewerCheck,
    ) {
        const current = await this.head(binding);
        // A failover can return a different signed publication at the same revision.
        // Match the complete release, including its access digest. Reservations change calls.
        if (
            !current.release ||
            current.revision !== head.revision ||
            !isDeepStrictEqual(current.release, head.release)
        )
            throw missing();
        // A withdrawal may commit during either the signed read or the viewer check.
        // Confirm the Work, publication and same viewer grant in the last statement.
        if (check) return this.currentViewer(binding, visitor, head.revision, check);
        return this.current(binding, visitor, { workSiRevision: head.revision });
    }

    private async currentViewer(
        binding: Binding,
        visitor: boolean,
        workSiRevision: number,
        check: ViewerCheck,
    ) {
        const { viewer, confirm } = await check();
        const work = await this.current(binding, visitor, { workSiRevision, viewer });
        confirm();
        return work;
    }

    async catalogItem(work: Directory, slug: string) {
        const binding = this.binding(work);
        const head = await this.head(binding);
        const source = head.release?.sources.find((row) => row.slug === slug);
        if (!head.release || !source) throw missing();
        await this.checkRelease(binding, head, true);
        return { release: head.release.id, text: source.title + ' — ' + source.description };
    }

    async publicEvidence(authorization: string, input: unknown) {
        const id = this.registry.workForEvidence(authorization);
        const work = id && (await this.load(id, undefined));
        if (!work || !this.registry.allowsEvidence(work, authorization)) throw missing();
        const binding = this.binding(work);
        const fields = record(input, ['release', 'question']);
        const query = question({ question: fields.question });
        if (
            !binding.evidenceTokenEnv ||
            !publicEnabled(work, binding) ||
            query.question.length > 1000
        )
            throw missing();
        const head = await this.head(binding);
        if (!head.release || fields.release !== head.release.id) throw missing();
        this.requireCapability(binding, head.release.profile, 'public-evidence-v1');
        const rows = retrieve(
            this.registry.signingKey!,
            head.release.id,
            head.release.sources,
            query,
            binding.retrieval,
        );
        const evidence = rows.map(({ slug, title, description }) => ({
            id: slug,
            text: title + ' — ' + description,
            url: '/item/' + slug,
        }));
        const current = await this.checkRelease(binding, head, true);
        if (!this.registry.allowsEvidence(current, authorization)) throw missing();
        return { release: head.release.id, audience: 'public', evidence };
    }

    async consult(
        binding: Binding,
        input: unknown,
        expectedRelease?: string,
        recheckAccess?: ViewerCheck,
    ) {
        const query = question(record(input, ['question']));
        const head = await this.head(binding);
        const release = head.release;
        if (expectedRelease !== undefined && release?.id !== expectedRelease) throw stale();
        const profile = binding.profiles.find((row) => row.id === release?.profile);
        if (
            !release ||
            !profile ||
            !binding.globalTokenEnv ||
            !binding.evidenceTokenEnv ||
            query.question.length > 1000
        )
            throw missing();
        this.requireCapability(binding, profile.id, 'public-evidence-v1');
        const approved = retrieve(
            this.registry.signingKey!,
            release.id,
            release.sources,
            query,
            binding.retrieval,
        );
        if (!approved.length)
            return this.noEvidence(binding, head, 'public-evidence-v1', true, recheckAccess);
        const globalGrant = binding.globalTokenEnv;
        const raw = await this.dispatch(
            binding,
            head,
            'public-evidence-v1',
            true,
            { viewer: recheckAccess },
            () => this.gateway.consult(profile, globalGrant, query.question),
        );
        return consultationAnswer(raw, release.id, approved, binding.origin);
    }

    async draft(
        binding: Binding,
        input: unknown,
        items: unknown[],
        options?: {
            release: string;
            operation: string;
            repair: boolean;
            recheckAccess?: RecheckAccess;
        },
    ) {
        const head = await this.head(binding);
        const release = head.release;
        const profile = binding.profiles.find((row) => row.id === release?.profile);
        if (!release || !profile) throw missing();
        if (options && options.release !== release.id) throw stale();
        this.requireCapability(binding, profile.id, 'directory-draft-v1');
        const request = prepareDraft(input, items);
        const examples = retrieve(
            this.registry.signingKey!,
            release.id,
            release.sources,
            {
                question: request.excerpt,
            },
            binding.retrieval,
        );
        const completion = draftRequest(request, examples);
        if (options?.repair)
            completion.system +=
                ' The previous selection was invalid. Return exactly two fields with contiguous, case-sensitive quotations and no extra formatting.';
        const result = await this.dispatch(
            binding,
            head,
            'directory-draft-v1',
            false,
            { editor: options?.recheckAccess },
            () =>
                this.gateway.complete(
                    profile,
                    release.deployment,
                    options
                        ? digest(['draft-v1', release.id, options.operation, options.repair]).slice(
                              0,
                              32,
                          )
                        : randomUUID().replaceAll('-', ''),
                    completion,
                    'directory-draft-v1',
                ),
        );
        return reviewedDraft(release.id, request, result);
    }

    private async visitorBinding(origin: string) {
        const workId = this.registry.workForOrigin(origin);
        const work = workId && (await this.load(workId, undefined));
        if (!work) throw missing();
        const binding = this.binding(work);
        if (binding.origin !== origin || !publicEnabled(work, binding)) throw missing();
        return binding;
    }

    async manifest(origin: string) {
        const binding = await this.visitorBinding(origin);
        if (!binding.discoverable) throw missing();
        const head = await this.head(binding);
        if (!head.release) throw missing();
        await this.checkRelease(binding, head, true);
        const sources = head.release.sources.map((row) => ({
            slug: row.slug,
            title: row.title,
            description: row.description,
            path: '/item/' + row.slug,
            digest: digest(row),
        }));
        return { work_si_release: head.release.id, origin, sources };
    }

    async visitor(origin: string, input: unknown) {
        return this.ask(await this.visitorBinding(origin), input, true);
    }

    async ask(
        binding: Binding,
        input: unknown,
        visitor = false,
        expectedRelease?: string,
        recheckAccess?: ViewerCheck,
    ) {
        const query = question(input);
        const head = await this.head(binding);
        const { release } = head;
        if (!release) throw missing();
        if (expectedRelease !== undefined && release.id !== expectedRelease) throw stale();
        const profile = binding.profiles.find((row) => row.id === release.profile);
        if (!profile) throw missing();
        const key = this.registry.signingKey!;
        this.requireCapability(binding, profile.id, 'directory-answer-v1');
        const evidence = retrieve(key, release.id, release.sources, query, binding.retrieval);
        if (!evidence.length)
            return this.noEvidence(binding, head, 'directory-answer-v1', visitor, recheckAccess);
        const result = await this.dispatch(
            binding,
            head,
            'directory-answer-v1',
            visitor,
            { viewer: recheckAccess },
            () =>
                this.gateway.complete(
                    profile,
                    release.deployment,
                    randomUUID().replaceAll('-', ''),
                    visitorRequest(query, evidence),
                    'directory-answer-v1',
                ),
        );
        return groundedAnswer(key, release.id, evidence, result);
    }
}
