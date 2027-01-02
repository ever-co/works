import { Command } from 'commander';
import { adoptDraft, draftApp } from './draft';
import { installRelease } from './install';
import { preview } from './preview';
import { oneStarters, previewWithOne } from './one';
import { checkApp, initApp, newApp, portNumber } from './project';
import { build, deploy, inspect, link, status } from './remote';
import { runApp, usage } from './output';

export const apps = new Command('apps').description(
    'Create and preview Apps, deploy trusted source or install signed releases',
);

function command(name: string, description: string) {
    return apps
        .command(name)
        .description(description)
        .option('--json', 'Write compact machine-readable output');
}

command('new <name>', 'Create a new App directory without a login or agent')
    .option(
        '--starter <id>',
        'small or static, or an offline One starter (' + Object.keys(oneStarters).join(', ') + ')',
        'small',
    )
    .option('--public', 'Propose public access for a static App')
    .action((name, options) => runApp(options.json, () => newApp(name, options)));

command('draft [name]', 'Propose a private App with One without running project code')
    .option('--repository <github-url>', 'Inspect a GitHub repository in your One workspace')
    .option('--ref <ref>', 'Branch, tag or commit to inspect with --repository')
    .option('--keep-in <resource>', 'Review storing the first document in a One App without Git')
    .option('--pull-request <resource>', 'Review a new document for a Git-connected One App')
    .option(
        '--accept-draft <digest>',
        'Accept the review_digest for the same repository and destination',
    )
    .option(
        '--target-report <file>',
        'Compare a repository proposal with a saved One target report. Repeat for alternatives',
        (file: string, previous: string[]) => [...previous, file],
        [] as string[],
    )
    .action((name, options) => runApp(options.json, () => draftApp(name, options)));

command('init [name]', 'Add .works/works.yml to an existing project without replacing files')
    .option('--from-draft <digest>', 'Write the exact local proposal reviewed with apps draft')
    .option('--starter <id>', 'small (existing Dockerfile, default) or static (public/index.html)')
    .option('--port <port>', 'Existing Dockerfile application port')
    .option('--public', 'Propose public access for a static App')
    .action((name, options) =>
        runApp(options.json, () =>
            options.fromDraft === undefined
                ? initApp(name, options)
                : adoptDraft(name, options),
        ),
    );

command('check', 'Validate .works/works.yml with the shared App rules')
    .option('--rights', 'Show the local development access request without granting it')
    .option(
        '--previous-document <file>',
        'Compare with an earlier version 2 document of the same App',
    )
    .action((options) => runApp(options.json, () => checkApp(process.cwd(), options)));

command('dev', 'Serve public/ on loopback or use the One development gateway')
    .option('--via <product>', 'Run the local One gateway with --via one')
    .option('--port <number>', 'Listen on this port instead of a free port')
    .action((options) =>
        runApp(options.json, async () => {
            const port = options.port ? portNumber(options.port) : 0;
            if (options.via !== undefined) {
                if (options.via !== 'one') usage('Use --via one for the local One gateway.');
                return previewWithOne(process.cwd(), port, !!options.json);
            }
            const server = await preview(process.cwd(), port);
            const address = server.address();
            if (!address || typeof address === 'string') {
                server.close();
                usage('Could not bind a local address.');
            }
            const url = 'http://127.0.0.1:' + address.port + '/';
            console.log(
                options.json
                    ? JSON.stringify({ event: 'preview_ready', url })
                    : 'Local files: ' + url + ' (Ctrl+C to stop)',
            );
            const stop = () => {
                server.close();
                server.closeAllConnections();
            };
            process.once('SIGINT', stop);
            process.once('SIGTERM', stop);
        }),
    );

command(
    'install <github-url>',
    'Install a signed GitHub release through Ever One without checking out its repository.',
)
    .option('--via <product>', 'Explicit installer: one')
    .option(
        '--publisher-key <file>',
        'Trusted public PEM, optional after remembering the publisher',
    )
    .option('--publisher-sha256 <fingerprint>', 'Full SHA-256 of the publisher DER public key')
    .option(
        '--publisher-workspace <id>',
        'Use current One workspace approval for one local GitHub install',
    )
    .option('--remember-publisher', 'Trust the supplied key for future installs of this repository')
    .option('--release-file <file>', 'Use a downloaded release for offline verification')
    .option('--require-asset-digest', 'Also verify GitHub release metadata and asset digest')
    .option('--digest <sha256>', 'Require this reviewed package digest')
    .option(
        '--target <id>',
        'One target for a container or --project (tgt_…, uses ONE_URL and ONE_API_KEY)',
    )
    .option(
        '--project <slug>',
        'Use an existing One development project with --target or --server-group',
    )
    .option(
        '--server-group <name>',
        'Select a healthy node in a One server group. Add --target if several match',
    )
    .option('--resource <id>', 'Existing One static resource (res_…, uses ONE_URL and ONE_API_KEY)')
    .option(
        '--approve-plan <sha256>',
        'Approve exactly the planHash from a static deployment dry run',
    )
    .option('--local', 'Use the local One gateway (the default)')
    .option('--no-run', 'Install locally without starting the gateway')
    .option('--dry-run', 'Verify and plan without deploying')
    .action((url, options) => runApp(options.json, () => installRelease(url, options)));

// Only the remaining commands talk to a Works organization.
export const unscopedAppCommands = [...apps.commands];

command(
    'inspect <github-url>',
    'Inspect trusted source with the connected Git account without creating a Work',
).action((url, options) => runApp(options.json, () => inspect(url)));

command(
    'link <github-url>',
    'Create an App Work from trusted source without starting an AI provisioner',
)
    .requiredOption('--name <slug>', 'New Work name and slug')
    .requiredOption('--confirm <owner/repo>', 'Confirm the exact repository after inspection')
    .option('--mode <mode>', 'link, fork or private-copy', 'link')
    .option('--owner <login>', 'Destination for a fork or private copy')
    .option('--target <choice>', 'none, your-cluster or ever-works-apps', 'none')
    .action((url, options) => runApp(options.json, () => link(url, options)));

command('status <app-id>', 'Read target, runtime and tracked source state').action((id, options) =>
    runApp(options.json, () => status(id)),
);

command('build <app-id>', 'Request a Build of an exact trusted source revision')
    .requiredOption('--commit <sha>', 'Reviewed commit on the tracked branch')
    .option('--wait', 'Wait for the requested Build to succeed')
    .action((id, options) => runApp(options.json, () => build(id, options.commit, options.wait)));

command('deploy <app-id>', 'Deploy one reviewed Build to the already configured Works target')
    .option('--build-id <uuid>', 'Exact deployable Build')
    .option('--commit <sha>', 'Build this reviewed commit, wait and deploy it')
    .option('--wait', 'Wait up to 30 minutes for this Deployment to go live')
    .action((id, options) =>
        runApp(options.json, async () => {
            if (Boolean(options.buildId) === Boolean(options.commit))
                usage('Choose exactly one of --commit or --build-id.');
            const buildId = options.buildId ?? (await build(id, options.commit, true)).data.buildId;
            return deploy(id, buildId, options.wait);
        }),
    );
