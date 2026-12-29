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
- `works work` - Create, generate, update, deploy and delete works; submit and remove items; register a repository
- `works apps` - Create and preview Apps, use trusted source with Works, or install a signed release with Ever One
- `works plugins` - Browse, enable and configure plugins
- `works kb` - List, read, upload and lock Knowledge Base documents of a work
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

## Install a signed release

Use a public GitHub repository and a publisher's P-256 public key obtained through
a trusted channel. No catalog entry or Git connection is needed. Install a version
of `ever-one` that supports `install` on your PATH. With the example publisher's
trusted key in `publisher.pem`, verify the release before starting it on loopback.

```bash
works apps install https://github.com/ever-co/one-app-example/releases/tag/v1.0.0 --via one --publisher-key publisher.pem --dry-run
works apps install https://github.com/ever-co/one-app-example/releases/tag/v1.0.0 --via one --publisher-key publisher.pem --local --digest sha256:d27e82d8a6dc2fa06e46de109a163f8606c46f6dec1ff10dceff7b77aa200e8f
```

Use the reviewed package digest to pin the exact bytes. To trust the same key for
future installs of this repository, add `--remember-publisher` to the local install
with `--publisher-key`. Then `works apps install https://github.com/ever-co/one-app-example --via one`
checks the latest signed release against the saved key. Without a trusted key the
installer requests approval. An absolute path in the shell's `ONE_APP_PUBLISHER_KEY`
can also supply a trusted PEM when no repository key has been saved.

For offline verification add `--release-file /path/to/ever-app-release.json`.
For online verification, `--require-asset-digest` additionally checks the GitHub
asset metadata and SHA-256 using REST API quota. If verification fails the
installer stops. It never switches to a source build.

For a public digest-pinned container, replace `--local` with `--target tgt_…`
and supply `ONE_URL` and `ONE_API_KEY` in the calling shell. Use `--dry-run` to
review the One deployment plan. A local static install receives neither variable.
Works excludes its own credentials and ignores project `.env` settings when
launching One.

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

Without `--wait` an accepted or queued request only confirms dispatch status.
With `--wait` the CLI checks the matching Build and Deployment, then requires
a fresh live runtime report. Each wait has a 30-minute limit. A timeout leaves
the request running. Check progress with `works apps status <app-id>`.

Use `--json` for machine-readable output. A Works command exits 3 when a person
must act and 124 after a wait expires. The release installer prints One's own
output and maps its person-action exit to 3.

## Test from the source checkout

After building the CLI, run `node --test apps/cli/test/apps-smoke.mjs` from the
repository root to check both starters. On POSIX (including WSL), with a build
of `ever-one` that supports `app pack` and `install` on PATH, run
`node --test apps/cli/test/apps-release-smoke.mjs` to sign a temporary App,
verify it offline, reject a project-supplied key and a different digest, compare
the loopback response with the signed file and check saved publisher trust.
The test uses an isolated home directory.

Documentation: [docs.ever.works/cli](https://docs.ever.works/cli/)

Website: [ever.works](https://ever.works)
