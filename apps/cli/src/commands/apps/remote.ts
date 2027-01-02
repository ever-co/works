import type {
    AppBuildSummary,
    AppSourceInspectResponse,
    AppRepositoryMode,
    AppDeployTargetChoice,
} from '@ever-works/contracts';
import { setTimeout as sleep } from 'node:timers/promises';
import { getHttpClient } from '../../services/http-client';
import { getCredentials } from '../auth';
import { AppError, usage, type AppResult } from './output';
import { githubRepo } from './install';
import { appName } from './project';

const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function uuid(value: string) {
    if (!uuidPattern.test(value)) usage('Use the App Work or Build UUID from Ever Works.');
    return value;
}
function sha(value: string) {
    if (!/^[\da-f]{40}$/i.test(value)) usage('Supply the full 40-character commit SHA.');
    return value.toLowerCase();
}
function person(hint: string): never {
    throw new AppError('person_required', hint, 3);
}

async function api<T>(path: string, body?: object): Promise<T> {
    if (!(await getCredentials())) person('Run works auth login before using an App Work.');
    const client = getHttpClient();
    const config = { maxRedirects: 0, validateStatus: () => true };
    const response =
        body === undefined
            ? await client.get<T>(path, config)
            : await client.post<T>(path, body, config);
    if (response.status === 401) person('Run works auth login and try again.');
    if (response.status === 404 && body !== undefined && path.includes('/deploy/builds/'))
        throw new AppError(
            'deploy_route_unavailable',
            'Check access to the App and Build. The Works server must support deployment by Build ID. No other deployment was requested.',
        );
    if (response.status < 200 || response.status >= 300) {
        const { code, unmet } = (response.data ?? {}) as {
            code?: string;
            unmet?: Array<{ code: string }>;
        };
        const safeCode = (value: unknown): value is string =>
            typeof value === 'string' && /^[a-zA-Z0-9_]{1,80}$/.test(value);
        const reasons = Array.isArray(unmet)
            ? unmet.map((item) => item?.code).filter(safeCode)
            : [];
        if (
            code === 'cluster_changed_unconfirmed' ||
            reasons.includes('cluster_changed_unconfirmed')
        )
            person('The owner must review the cluster credential on the App’s Deploy tab.');
        throw new AppError(
            safeCode(code) ? code : 'request_failed',
            'Works refused this request (HTTP ' +
                response.status +
                ').' +
                (reasons.length ? ' ' + reasons.join(', ') : ''),
            1,
            { reasons },
        );
    }
    return response.data;
}

async function inspectRepo(input: string) {
    return api<AppSourceInspectResponse>('/works/app-source/inspect', {
        repositoryUrl: githubRepo(input),
        gitProvider: 'github',
    });
}

export async function inspect(input: string): Promise<AppResult> {
    const {
        repository,
        modes,
        defaultMode,
        license,
        deployTargets,
        existingAppWork,
        scanIncomplete,
        blueprint,
        targetOwners,
    } = await inspectRepo(input);
    const data = {
        repository: repository.fullName,
        branch: repository.defaultBranch,
        modes,
        defaultMode,
        license: license.class,
        blueprint: blueprint.status,
        targets: deployTargets,
        existingApp: existingAppWork?.id,
        scanIncomplete,
        owners: targetOwners.filter((o) => o.available).map((o) => o.login),
    };
    return { data, message: JSON.stringify(data, null, 2) };
}

interface LinkOptions {
    name: string;
    confirm: string;
    mode: AppRepositoryMode;
    owner?: string;
    target: AppDeployTargetChoice;
}

export async function link(input: string, options: LinkOptions): Promise<AppResult> {
    const name = appName(options.name);
    const { mode, owner, target } = options;
    const source = await inspectRepo(input);
    const repo = githubRepo(source.repository.url);
    if (
        source.repository.fullName !== options.confirm ||
        repo !== 'https://github.com/' + options.confirm
    )
        usage('Inspect the repository and pass its exact owner/repository with --confirm.');
    if (!['link', 'fork', 'private-copy'].includes(mode) || !source.modes[mode]?.available)
        usage('Choose an available repository mode from apps inspect.');
    if (
        mode !== 'link' &&
        (!owner || !source.targetOwners.some((o) => o.login === owner && o.available))
    )
        usage('Select an available --owner for a fork or a private copy.');
    if (mode === 'link' && owner) usage('Only forks and private copies have an --owner.');
    if (!['none', 'your-cluster', 'ever-works-apps'].includes(target))
        usage('Invalid Works target.');
    const offer = source.deployTargets[target];
    if (!offer?.available || (target !== 'none' && !offer.providerId))
        person('Choose a target offered by works apps inspect.');
    const result = await api<{ work: { id: string }; alreadyExisted?: boolean }>('/works', {
        name,
        slug: name,
        description: source.repository.fullName,
        organization: false,
        gitProvider: 'github',
        kind: 'app',
        repositoryUrl: repo,
        repositoryMode: mode,
        autoProvision: false,
        ...(owner ? { targetOwner: owner } : {}),
        ...(target !== 'none' ? { deployProvider: offer.providerId } : {}),
    });
    const id = uuid(result.work.id);
    return {
        data: { id, existing: !!result.alreadyExisted },
        message: 'App Work ' + id,
        next: 'works apps status ' + id,
    };
}

interface Runtime {
    state: string;
    target: string;
    stale: boolean;
    url: string | null;
    currentDeployment?: { id: string; state: string } | null;
}
interface Spec {
    headCommitSha: string | null;
    effectiveCommitSha: string | null;
    validationStatus: string;
    evaluationPending: boolean;
}
interface History {
    deployments: Array<{ id: string; state: string; current: boolean; buildId: string | null }>;
}
export async function status(id: string): Promise<AppResult> {
    const base = '/works/' + uuid(id);
    const [runtime, spec] = await Promise.all([
        api<Runtime>(base + '/app-status'),
        api<Spec>(base + '/app-spec'),
    ]);
    const data = {
        id,
        state: runtime.state,
        target: runtime.target,
        url: runtime.url,
        stale: runtime.stale,
        deployment: runtime.currentDeployment?.id,
        head: spec.headCommitSha,
        effective: spec.effectiveCommitSha,
        validation: spec.validationStatus,
        evaluationPending: spec.evaluationPending,
    };
    return { data, message: JSON.stringify(data, null, 2) };
}

async function pause(deadline: number) {
    if (Date.now() >= deadline)
        throw new AppError(
            'timeout',
            'Timed out. The request may still be running. Use works apps status.',
            124,
        );
    await sleep(Math.min(2500, deadline - Date.now()));
}

async function ensureEffective(base: string, commit: string) {
    const spec = await api<Spec>(base + '/app-spec');
    if (
        spec.evaluationPending ||
        spec.effectiveCommitSha !== commit ||
        spec.headCommitSha !== commit ||
        !['valid', 'valid_with_warnings'].includes(spec.validationStatus)
    )
        person(
            'Check the App spec and wait until the reviewed commit is both the tracked and effective revision.',
        );
}

export async function build(id: string, commit: string, wait: boolean) {
    const base = '/works/' + uuid(id);
    const commitSha = sha(commit);
    await ensureEffective(base, commitSha);
    let { build } = await api<{ build: AppBuildSummary }>(base + '/builds', { commitSha });
    const buildId = uuid(build.id);
    const deadline = Date.now() + 30 * 60_000;
    while (true) {
        if (build.id !== buildId || build.commitSha !== commitSha)
            throw new AppError('build_changed', 'Build identity changed.');
        if (build.status === 'succeeded' && build.deployable) break;
        if (!['queued', 'running'].includes(build.status))
            throw new AppError('build_unavailable', 'This Build is not deployable.');
        if (!wait) break;
        await pause(deadline);
        build = await api<AppBuildSummary>(base + '/builds/' + buildId);
    }
    return {
        data: { id, buildId, commitSha, status: build.status, deployable: build.deployable },
        message: 'Build ' + buildId + ' is ' + build.status,
        next: build.deployable
            ? 'works apps deploy ' + id + ' --build-id ' + buildId + ' --wait'
            : 'works apps status ' + id,
    };
}

export async function deploy(id: string, buildId: string, wait: boolean): Promise<AppResult> {
    const base = '/works/' + uuid(id);
    const build = await api<AppBuildSummary>(base + '/builds/' + uuid(buildId));
    if (build.id !== buildId || !build.deployable || build.status !== 'succeeded')
        throw new AppError(
            'build_unavailable',
            'Choose a successful, deployable Build of this App Work.',
        );
    await ensureEffective(base, sha(build.commitSha));
    const reply = await api<{
        deploymentId?: string;
        queuedDeploymentId?: string;
        status: string;
        dispatched?: boolean;
    }>(base + '/deploy/builds/' + buildId, {});
    if (!['accepted', 'queued'].includes(reply.status))
        throw new AppError('deploy_refused', 'The deployment was not accepted.');
    const deploymentId = uuid(
        (reply.status === 'queued'
            ? (reply.queuedDeploymentId ?? reply.deploymentId)
            : reply.deploymentId) ?? '',
    );
    const data = { id, buildId, deploymentId };
    if (!wait)
        return {
            data: { ...data, status: reply.status, dispatched: reply.dispatched },
            message: 'Deployment ' + deploymentId + ' is ' + reply.status,
            next: 'works apps status ' + id,
        };
    const deadline = Date.now() + 30 * 60_000;
    while (true) {
        const { deployments } = await api<History>(base + '/app-deployments');
        const current = deployments.find((row) => row.id === deploymentId);
        if (
            current &&
            ['ERROR', 'CANCELED', 'TIMEOUT', 'ROLLED_BACK', 'SUPERSEDED'].includes(current.state)
        )
            throw new AppError(
                'deployment_failed',
                'This Deployment ended without going live.',
                1,
                { ...data, state: current.state },
            );
        if (current?.state === 'READY' && current.current && current.buildId === buildId) {
            const runtime = await api<Runtime>(base + '/app-status');
            if (
                runtime.currentDeployment?.id === deploymentId &&
                runtime.state === 'live' &&
                runtime.stale === false
            )
                return {
                    data: { ...data, status: 'live', url: runtime.url },
                    message: 'Live: ' + (runtime.url ?? deploymentId),
                };
        }
        await pause(deadline);
    }
}
