import { runInstall } from './one';
import { resolve } from 'node:path';
import { usage } from './output';

export function githubRepo(value: string) {
    if (
        !/^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}\/?$/.test(
            value,
        )
    ) {
        usage('Supply an HTTPS GitHub repository URL without credentials, query, tag or fragment.');
    }
    const repo = value.replace(/\/$/, '').replace(/\.git$/, '');
    if (repo.endsWith('/') || repo.endsWith('.') || repo.endsWith('.git'))
        usage('Supply a GitHub repository name.');
    return repo;
}

function releaseUrl(input: string) {
    const tagPath = '/releases/tag/';
    const at = input.indexOf(tagPath);
    if (at === -1) return githubRepo(input);
    const tag = input.slice(at + tagPath.length).replace(/\/$/, '');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,127}$/.test(tag) || tag.includes('..') || tag.endsWith('.'))
        usage('Invalid GitHub release tag.');
    return githubRepo(input.slice(0, at)) + tagPath + tag;
}

interface Options {
    digest?: string;
    via?: string;
    publisherKey?: string;
    publisherSha256?: string;
    publisherWorkspace?: string;
    resource?: string;
    approvePlan?: string;
    rememberPublisher?: boolean;
    requireAssetDigest?: boolean;
    releaseFile?: string;
    target?: string;
    project?: string;
    serverGroup?: string;
    /** Commander represents --no-run as run: false. */
    run?: boolean;
    dryRun?: boolean;
    local?: boolean;
    json?: boolean;
}

/** One verifies the release, selects the target and owns its stdout. Never fall back to source. */
export async function installRelease(url: string, options: Options): Promise<void> {
    if (options.via !== 'one') usage('Select the release installer explicitly with --via one.');
    if (options.publisherKey === '' || options.releaseFile === '')
        usage('Supply a nonempty file path.');
    const placement = options.target !== undefined || options.serverGroup !== undefined;
    const remote = options.resource !== undefined || placement;
    if (options.run === false && (remote || options.dryRun))
        usage('Use --no-run only for a local install without --dry-run.');
    if (options.publisherWorkspace !== undefined) {
        if (!/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(options.publisherWorkspace))
            usage('Supply the 26-character ID of the One workspace.');
        if (
            remote ||
            options.project !== undefined ||
            options.approvePlan !== undefined ||
            options.releaseFile ||
            options.publisherKey ||
            options.publisherSha256 !== undefined ||
            options.rememberPublisher
        )
            usage(
                'Use --publisher-workspace for a local GitHub release. Omit --target, --resource, ' +
                    '--server-group, --project, --approve-plan, --release-file, --publisher-key, ' +
                    '--publisher-sha256 and --remember-publisher.',
            );
    }
    if (options.publisherSha256 !== undefined) {
        if (!/^(?:sha256:)?[a-fA-F0-9]{64}$/.test(options.publisherSha256))
            usage('Supply the full 64-digit SHA-256 of the publisher DER public key.');
        if (options.publisherKey || options.releaseFile)
            usage('Use --publisher-sha256 online without --publisher-key or --release-file.');
    }
    if (
        options.rememberPublisher &&
        (!(options.publisherKey || options.publisherSha256) || remote || options.dryRun)
    )
        usage('Remember a publisher only on a local install with an explicit key or fingerprint.');
    if (options.requireAssetDigest && options.releaseFile)
        usage('GitHub asset verification requires an online release. Omit --release-file.');
    if ((remote && options.local) || (placement && options.resource !== undefined))
        usage('Choose a local install, an existing resource or a One target placement.');
    if (options.serverGroup !== undefined) {
        if (!options.project) usage('Use --server-group with a One --project.');
        if (!/^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,61}[A-Za-z0-9])?$/.test(options.serverGroup))
            usage('Supply a One server group name of up to 63 characters.');
    }
    if (options.project !== undefined) {
        if (!placement)
            usage('Use --project with --target or --server-group for a public static App.');
        if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(options.project))
            usage('Supply the existing One App project slug in lowercase.');
    }
    if (
        options.resource !== undefined &&
        !/^res_[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(options.resource)
    )
        usage('Supply the exact One resource ID starting with res_.');
    if (
        options.approvePlan !== undefined &&
        (!(options.resource || options.project) ||
            options.dryRun ||
            !/^sha256:[a-f0-9]{64}$/.test(options.approvePlan))
    )
        usage(
            'Use --approve-plan with --resource or --project and the planHash from a previous dry run.',
        );
    if (options.target !== undefined && !/^tgt_[a-zA-Z0-9_-]{1,124}$/.test(options.target))
        usage('Supply a One target ID starting with tgt_.');
    const args = ['install', releaseUrl(url)];
    if (options.publisherKey) args.push('--publisher-key', resolve(options.publisherKey));
    if (options.publisherSha256) args.push('--publisher-sha256', options.publisherSha256);
    if (options.publisherWorkspace) args.push('--publisher-workspace', options.publisherWorkspace);
    if (options.rememberPublisher) args.push('--remember-publisher');
    if (options.requireAssetDigest) args.push('--require-asset-digest');
    if (options.digest !== undefined) {
        if (!/^sha256:[a-f0-9]{64}$/.test(options.digest))
            usage('Supply a sha256: package digest.');
        args.push('--digest', options.digest);
    }
    if (options.releaseFile) args.push('--release-file', resolve(options.releaseFile));
    if (options.target) args.push('--target', options.target);
    if (options.project) args.push('--project', options.project);
    if (options.serverGroup) args.push('--server-group', options.serverGroup);
    if (options.resource) args.push('--resource', options.resource);
    if (options.approvePlan) args.push('--approve-plan', options.approvePlan);
    if (options.local) args.push('--local');
    if (options.run === false) args.push('--no-run');
    if (options.dryRun) args.push('--dry-run');
    if (options.json) args.push('--json');

    await runInstall(
        args,
        options.publisherWorkspace ? 'workspace' : remote ? 'deployment' : 'local',
    );
}
