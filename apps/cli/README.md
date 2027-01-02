# Ever Works CLI

The command-line interface for Ever Works - Open Work Builder Platform.

## Installation

```bash
npm install -g ever-works-cli
```

Requires Node.js 20 or later. The package installs one program under two names, `works` and `ever-works`. This page writes the short form. `ever works ...` does the same with an [Ever CLI](https://github.com/ever-co/cli) that forwards to product command lines (`ever-cli` 0.0.13 on npm does not yet).

## Usage

```bash
works --help
works auth login --api-url https://api.ever.works
```

Every command and group accepts `--help`, for example `works fleet commands run --help`.

## Commands

- `works auth` - Sign in (browser, pasted token or Ever ID code), check the session, sign out
- `works org` - List your organizations and choose the one you work in
- `works work` - Create, generate, update, deploy and delete works; submit and remove items; register a repository
- `works apps` - Create and preview Apps, use trusted source with Works, or install a signed release with Ever One
- `works plugins` - Browse, enable and configure plugins
- `works kb` - List, read, write, upload and lock Knowledge Base documents of a work
- `works fleet` - Your computers: sessions, commands, checkouts, logs, services, Docker, ports, schedules, virtual and cloud computers, usage, Actions runners
- `works completion <bash|zsh|fish>` - Print a shell completion script

## Start an App locally

```bash
works apps new notes
cd notes
works apps check
works apps dev
```

Open the loopback address, edit `public/index.html`, and refresh. Press Ctrl+C to stop.
The default `small` starter includes a Dockerfile, a Node server on port 3000 and
`/healthz`. Preview serves files from `public/` only. It runs no project scripts and
does not emulate the gateway, identity, services or containers. Keep credentials
and private files out of `public/`.

For a static S1 project use `works apps new notes --starter static`. Access defaults to
members. `--public` proposes wider access in the document and grants no permissions.
The current Works Kubernetes path uses version 1 App specifications, so choose the
small starter for that path. The static starter uses version 2.

To adopt an existing project, run `works apps init notes --port 8080` beside its Dockerfile
or `works apps init notes --starter static` beside a `public/index.html` file.
Both preserve existing files and refuse to replace `.works/works.yml`.
`check` applies the shared App rules to one UTF-8 YAML document up to 256 KiB without
aliases or custom tags. Deployment readiness depends on the selected server and target.

## Review a project before adopting it

For a project without an App document, install `ever-one` with `app draft` on PATH.
Run the following command in the project folder. It works offline and runs no project scripts.

```bash
works apps draft notes --json
```

Read the proposed private document, field sources, guesses and questions.
To write it, use the same folder and App name. Replace `REVIEWED_DIGEST` with the full
`sha256:…` value in the local report's `digest` field.

```bash
works apps init notes --from-draft REVIEWED_DIGEST
works apps check --rights
```

One checks the proposal again before writing `.works/works.yml`. A changed proposal,
a different checkout or an existing document stops the write. Review access separately.
The `--starter`, `--public` and `--port` options cannot modify an accepted draft.

### Inspect a GitHub project before checkout

Set `ONE_URL` and `ONE_API_KEY` in your shell for a One workspace with a GitHub reader
and `deploy-flow:read` access. Replace the sample repository with yours.

```bash
works apps draft notes --repository https://github.com/example/notes --ref main --json
```

Omit `--ref` to use the default branch. The report names one commit and shows which
document requirements fit your local development target. To compare other targets,
repeat `--target-report path/to/report.json` for up to 16 reports from the last 24 hours.
The files stay local. The comparison grants no deployment rights.

Works prints One's report directly. The command above only inspects the repository.
To adopt locally, check out the printed commit, run `works apps draft` in that folder
and review the local `digest` before using `--from-draft`.

### Save the first App document in One or propose it on GitHub

Use a version of `ever-one` that supports repository destinations. Pick an existing
One App resource with no App document. Specify its resource ID and choose one path.

- Use `--keep-in` for a One App without a Git source. Acceptance saves the first
  document and its audit record in One. The original repository stays unchanged.
- Use `--pull-request` for a One App connected to the same repository at its root.
  Select the tracked branch. Acceptance asks One to open a pull request against it.

Keep `ONE_URL` and `ONE_API_KEY` in your shell and use the same account throughout.
Reviewing or accepting a destination requires both `deploy-flow:read` and
`app-document:write`. A pull request also requires `sources:write`.
For a connected App, replace the repository, branch and resource below.

```bash
repo=https://github.com/example/notes
works apps draft notes --repository "$repo" --ref main --pull-request res_ID --json
```

Check the proposed document, commit, resource and branch. Repeat the command with
the complete `sha256:…` value from `review_digest` in place of `REVIEWED_DIGEST`.

```bash
works apps draft notes --repository "$repo" --ref main --pull-request res_ID --accept-draft REVIEWED_DIGEST --json
```

For a stored document, replace `--pull-request res_ID` in **both** commands with
`--keep-in res_ID` and review that destination's digest. One rechecks the proposal
on acceptance. If anything changes, review again. If the connection drops, inspect
the resource and any proposed branch before retrying. Neither choice merges code,
creates a Works project or deploys the App.

## Create an App from a One starter

Use `works apps new NAME --starter ID` with a version of `ever-one` on PATH that
includes the selected starter. Pick a private starter and a new folder name
of up to 32 lowercase letters, digits and hyphens, beginning with a letter.

| ID | What you can edit | Next step |
| --- | --- | --- |
| `web` | Notes page, SQLite worker and migrations | Preview with the people page below |
| `worker` | Minimal handler in `dist/index.js` | Run `works apps dev --via one` |
| `tools` | Read-only SQLite worker and `openapi.yml` | Preview as a member and visit `/health` and `/api/notes` |
| `server-node`, `server-python`, `server-rust` | Notes page and PostgreSQL API in your preferred language | Follow the generated README for a container host, database and gateway |

For example, to start with Python, run the following commands.

```bash
works apps new field-notes --starter server-python
cd field-notes
works apps check --rights
```

The server starters need a compatible container host. The local worker preview
cannot supply their database or signed gateway identity.

### Preview a web App

Install the Linux x86-64 preview of `ever-one` with its bundled worker runtime on PATH.
In a new parent folder, run the following commands.

```bash
works apps new travel-log --starter web
cd travel-log
works apps check
works apps dev --via one
```

Before running it, you can review local development permissions with
`works apps check --rights`. To compare two version 2 documents for the same
App, run `works apps check --rights --previous-document ../original.yml`.
Add `--json` for the rights hash, access changes, roles, needs and schedules
under `data.review`. Works reads the documents locally. You can compare that
report with `ever one app check --rights --json` under `review`. Neither check
grants access or installs the App.

Works asks One to copy the pinned offline starter and checks the resulting App
document with the shared rules. This creates a new folder without running a project
script, initialising Git, installing packages, signing in or contacting an agent.
It refuses `--public` and existing destinations. The default Works starter and
static preview are unchanged.

Open the printed address. Use the separate people page to try Ana, Ben and
Visitor, then refresh. Ana can add and edit notes. The gateway signs local test
identities and keeps a private development SQLite file outside the checkout.
The file is unencrypted. Use sample data. Stop with Ctrl+C.
Use `--json` on `dev --via one` for One's readiness record. Treat local URLs
as private. This preview gives no permission to install a database or call tools.

## Install a signed release

Install a version of `ever-one` that supports `install` on your PATH.
Use a public GitHub repository and the publisher's full public key fingerprint
obtained independently. Local installation needs no catalog entry, login or Git
connection. For the example release, One reads `publisher.pem` from the exact tag
and checks its DER SHA-256 fingerprint before verifying the signed files.

```bash
repo=https://github.com/ever-co/one-app-example/releases/tag/v1.0.0
key=361043043e1dc834192949c2151d35fba68c982c7670fa8eda163de73a571454
works apps install "$repo" --via one --publisher-sha256 "$key" --dry-run
works apps install "$repo" --via one --publisher-sha256 "$key" --local --digest sha256:d27e82d8a6dc2fa06e46de109a163f8606c46f6dec1ff10dceff7b77aa200e8f
```

Use the reviewed package digest to pin the exact bytes. If you have the trusted
P-256 public key locally, replace `--publisher-sha256 "$key"` with
`--publisher-key publisher.pem`. To trust the same key for future installs of this
repository, add `--remember-publisher` to the local install with either form
of publisher identification.
Then `works apps install https://github.com/ever-co/one-app-example --via one`
checks the latest signed release against the saved key. Without a trusted key the
installer requests approval. An absolute path in the shell's `ONE_APP_PUBLISHER_KEY`
can also supply a trusted PEM when no repository key has been saved.

For a local install using your team's current One publisher approval, copy the
26-character workspace ID from **App publishers** in One. Configure `ONE_URL`
and `ONE_API_KEY` in your shell. Run the following command with that ID.

```bash
works apps install "$repo" --via one --publisher-workspace WORKSPACE_ID
```

One checks the public GitHub attachment (up to 1 MiB) with that workspace on
every invocation. The App runs locally. This mode does not save a new trust
decision or replace the named local version. Use `--dry-run` for the plan.
If the publisher is withdrawn, the next workspace check stops the install.

To save the verified App for offline use and leave its local gateway stopped,
run the following commands. The first command installs the release and remembers
the publisher for this repository. The second starts the saved copy.

```bash
works apps install "$repo" --via one --publisher-sha256 "$key" --remember-publisher --no-run
ever one app run one-app-example
```

Use `--dry-run` for verification alone. You cannot combine it or a remote
destination with `--no-run`.

For offline verification, supply a trusted PEM or a previously saved key and
add `--release-file /path/to/ever-app-release.json`.
For online verification, `--require-asset-digest` additionally checks the GitHub
asset metadata and SHA-256 using REST API quota. If verification fails the
installer stops. It never switches to a source build.

## Publish a static App without an agent

Use `--public` only for files intended for everyone. Run these commands from a
parent directory outside the repository. Keep the signing key private.

```bash
works apps new paper --starter static --public
cd paper
works apps check
ever-one app keygen --out ../publisher.der
```

Edit `public/index.html` and review the shared `.works/works.yml` file.
Initialize a Git repository in `paper`. To support fingerprint verification,
copy the generated **public** key from `../publisher.pem` to `publisher.pem`
before committing. Share its fingerprint independently. Commit your changes,
replace the repository URL and sign the reviewed revision.

```bash
ever-one app pack --repository https://github.com/OWNER/paper --tag v1.0.0 \
  --commit "$(git rev-parse HEAD)" --key ../publisher.der
```

Attach `ever-app-release.json` to the GitHub release for that tag and revision.
The signature covers the package. The publisher supplies the commit identifier.

## Deploy a signed release with One

The explicit workspace check above and deployment via `--resource`, `--target` or
`--server-group` pass the caller's `ONE_URL` and `ONE_API_KEY` to One. Set them in your shell. Works excludes its own tokens and ignores project
`.env` values when launching One. Use `--target tgt_…` for a public digest-pinned
container and review its plan with `--dry-run`.

The published `one-app-example` release omits the public policy and stays local.
Use your own signed public release and trusted key for either static deployment below.

### Create a static App in an existing One project

Select an App project with an unprotected development environment and a healthy
workspace target (node, Kubernetes or GitOps). One builds `public/` for port 8080.
A node gets a public HTTP route. Kubernetes and GitOps get a cluster-internal
Service without ingress. The project and capacity must already exist.

```bash
repo=https://github.com/OWNER/paper/releases/tag/v1.0.0
project=my-project
target=tgt_ID
works apps install "$repo" --via one --publisher-key publisher.pem \
  --project "$project" --target "$target" --dry-run --json
```

Review the publisher, package, project, development environment, target and
network exposure. Set `planHash` to the exact hash returned in this plan. A plan for a
different destination cannot approve this deployment.

```bash
works apps install "$repo" --via one --publisher-key publisher.pem \
  --project "$project" --target "$target" --approve-plan "$planHash" --json
```

Repeating a successful install reuses the matching resource. If the name is
already taken by a different App or the resource has custom settings, One
stops for review. Inspect that resource before considering an explicit update.

### Choose one node from a server group

For a signed public static App, use an existing One server group to narrow placement.

```bash
ever one app targets --server-group west
works apps install "$repo" --via one --publisher-key publisher.pem \
  --project "$project" --server-group west --dry-run --json
```

If several healthy nodes match, add `--target tgt_ID` to select one.
Keep the same group and target options when replacing `--dry-run` with
`--approve-plan "$planHash"`. One checks membership and the approved group settings
again. The App runs on a single node.

### Update an existing static App

Choose an existing non-production App resource with
the same App name, an assigned target, static build strategy and output
directory `public`. It must have no custom build commands, Git source or image
source. Use its resource ID from your One server.

```bash
repo=https://github.com/OWNER/paper/releases/tag/v1.0.0
resource=res_ID
works apps install "$repo" --via one --publisher-key publisher.pem --resource "$resource" --dry-run --json
```

Review the publisher, package, placement and generation. For automation, set
the shell variable `planHash` to the exact `planHash` from this response.

```bash
works apps install "$repo" --via one --publisher-key publisher.pem --resource "$resource" --approve-plan "$planHash" --json
```

For either static deployment, omit both `--approve-plan` and `--json` to confirm interactively. A
changed plan requires a fresh review. One submits only the signed files, then
waits up to five minutes for the deployment. `ready` confirms the current release
is running at the requested generation. A repeat can return `unchanged` after
checking the previous deployment. Inspect `source_updated` or `unconfirmed`
before retrying. Neither confirms a running release.

For local source, use `ever-one link res_ID` in the App folder to bind that
folder to the existing resource. Review `ever-one deploy --plan` and run
`ever-one deploy` and `ever-one status` there. A signed installation can run
from any directory and does not change the folder link.

## Deploy trusted source with Works

Push the project to your GitHub repository, connect the account in Works and
sign in with `works auth login`. Inspect the repository and review its owner,
license, available modes and hosting choices before linking.

```bash
works apps inspect https://github.com/example/notes
works apps link https://github.com/example/notes --name notes --confirm example/notes --target your-cluster
works apps status <app-id>
works apps deploy <app-id> --commit <full-reviewed-sha> --wait
```

`link` creates an App Work without starting the AI provisioner. The default target is
`none`. Use `your-cluster` for Kubernetes or `ever-works-apps` where managed hosting
is offered. To fork or privately copy into an offered account, add
`--mode fork --owner <login>` or `--mode private-copy --owner <login>`.

Use the App Work ID printed by `link`. Review the target, credential and namespace
in Works, then wait for the App spec to become effective. Deployment accepts the
exact tracked and effective revision. For separate steps, use
`works apps build <app-id> --commit <sha> --wait` and
`works apps deploy <app-id> --build-id <build-id> --wait`. The Works server needs
the pinned Build route `POST /api/works/:id/deploy/builds/:buildId`. This route
cannot approve a cluster change. An older server may return 404.

Using `deploy --commit` always waits for the Build. Without `--wait`, an accepted
or queued Deployment only confirms dispatch status. Add `--wait` to check the matching
Deployment and require a fresh live runtime report. The Build and Deployment waits
run in sequence. Each has a 30-minute limit. A timeout leaves the request running.
Check progress with `works apps status <app-id>`. If the effective revision lags
behind the tracked commit, review the App in Works before retrying. A cluster
change or dependency retry needs an interactive decision in Works.

Use `--json` for machine-readable output. A Works command exits 3 when a person
must act and 124 after a wait expires. The One release installer, draft and
preview commands pass through One's output and exit codes, mapping its
person-action exit 6 to Works exit 3.

## Test from the source checkout

After building the CLI, run `node --test apps/cli/test/apps-smoke.mjs` from the
repository root to check both starters. On POSIX (including WSL), with a build
of `ever-one` that supports `app pack` and `install --no-run` on PATH, run
`node --test apps/cli/test/apps-release-smoke.mjs` to sign a temporary App,
verify it offline, reject a project-supplied key and a different digest, save
the release without launching, then use the remembered publisher to serve it
and compare the loopback response with the signed file.
The test uses an isolated home directory.

On Linux or WSL, run `python3 apps/cli/test/apps-resource-smoke.py` as a regular
user with Node, Git, zstd, PostgreSQL's `initdb` and `pg_ctl`, and `ever-one` on
PATH. It starts a disposable database and One server, signs the Works static
starter and checks both an existing resource and a new development placement.
It checks that empty and mismatched server groups and missing or mismatched
approvals leave the project unchanged. It then verifies the uploaded bytes,
release status and replay behavior with test executors.
No external provider account is used.

Documentation: [docs.ever.works/cli](https://docs.ever.works/cli/)

Website: [ever.works](https://ever.works)
