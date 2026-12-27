# ADR-003: `pnpm.overrides` for Transitive Vulnerability Pinning

## Status

**Accepted** — In use

## Date

2026-05-02

## Context

Like every monorepo with a deep dependency graph, the Ever Works
platform regularly accumulates Dependabot vulnerability alerts on
**transitive** dependencies — packages we don't import directly but
that come in via something we do (e.g. `protobufjs` via Google AI
SDK, `minimatch` via every Glob library, `vite` via Docusaurus).

In one cleanup pass during this session we went from **74
vulnerability alerts (1 critical, 37 high, 33 moderate, 3 low)** down
to **23 (0 critical, 9 high, 13 moderate, 1 low)** without bumping
any of our direct dependencies. The remaining 23 are alerts where
the safe upgrade is also a major-version bump for one of our
top-level deps and needs separate validation.

This ADR records how we did it, why we chose this mechanism over the
alternatives, and the rules we follow when adding/removing entries.

## Decision

We use **`pnpm.overrides`** in the root `package.json` to force-pin
unsafe transitive dependencies to safe versions across the entire
workspace.

```jsonc
// package.json (excerpt — current state on develop)
{
	"pnpm": {
		"overrides": {
			"protobufjs@<7.5.5": ">=7.5.5",
			"protobufjs@>=8.0.0 <8.0.1": ">=8.0.1",
			"minimatch@<3.1.4": ">=3.1.4",
			"minimatch@>=4.0.0 <9.0.7": ">=9.0.7",
			"minimatch@>=10.0.0 <10.2.3": ">=10.2.3"
			// ... 17 more entries
		}
	}
}
```

Every entry uses **versioned override syntax**: the key is the
range that should be replaced (e.g. `"protobufjs@<7.5.5"`), the
value is the safe range (`">=7.5.5"`). Entries are scoped to the
problem semver range so we don't accidentally force-bump a major
version when only some sub-ranges are vulnerable.

## Rules of the Road

### Adding an override

A new override is justified when:

1. Dependabot (or `pnpm audit`) reports a CVE on a transitive
   package.
2. We can't easily upgrade the direct dep that pulls it in (because
   that's a major-version bump or because the maintainer hasn't
   shipped a patched version yet).
3. The override version is **a patch / minor bump within the same
   major** as the version we'd be using anyway. If it's a major bump,
   it goes into a follow-up rather than an override (see "When NOT
   to use overrides" below).

Steps:

1. Read the Dependabot alert to confirm the CVE applies to our
   actual usage (some CVEs only fire under specific configs).
2. Add a versioned override (`"<pkg>@<vulnerable-range>": ">=<safe-version>"`).
   Use a precise lower bound — `<7.5.5` not just `*` — so we don't
   force-pin packages that aren't vulnerable.
3. Run `pnpm install` and watch for resolution errors. If pnpm
   refuses (peer dep mismatch), back off to a wider safe range or
   drop the override.
4. **Run `pnpm --filter ever-works-docs build` and `pnpm test`.**
   Overrides are a blunt instrument — they can break consumers that
   relied on the old API. We learned this the hard way (see "Lessons
   Learned" below).
5. Commit with a message that names the package and the CVE class,
   e.g. `chore(security): force minimatch >=9.0.7 to fix CVE-XXX`.

### Removing an override

An override should come out when:

1. The package that pulled in the vulnerable version has shipped a
   release that pins a safe range itself, **and** we've upgraded to
   that release.
2. We've moved off the package entirely (rare for transitives).

Steps:

1. Verify with `pnpm why <pkg>` that the new direct-dep version no
   longer pulls in the vulnerable range.
2. Remove the override entry.
3. Run `pnpm install` + Docusaurus build + tests.
4. Commit with `chore(security): drop now-unnecessary <pkg> override`.

We **don't** leave dead overrides around "just in case" — they
silently cap future upgrades and accumulate maintenance debt.

### When NOT to use overrides

`pnpm.overrides` is the wrong tool when:

- **The required version is a major bump** that breaks the
  consumer's API. We hit this with `path-to-regexp` — Docusaurus 6
  uses `v6` API; forcing `>=8.4.0` produced
  `(0, path_to_regexp.default) is not a function` at build time.
  Reverted, then the right answer was to wait for Docusaurus to
  release a version that pulls a safe `path-to-regexp` itself.
- **The fix needs a code change in our code.** If the CVE requires
  a config change (e.g. disabling a vulnerable feature) the override
  alone won't help.
- **The CVE doesn't actually apply to our usage.** Sometimes the CVE
  fires on a code path we don't take. Documenting "we don't use this
  feature so the CVE is N/A" in a comment near the dep is better
  than silently force-bumping.
- **The package is in our own workspace.** Workspace packages move
  via direct version bumps in their `package.json`, not via the
  root override block.

**Two major bumps that are safe here (added 2026-12-20).** The advisories on `glob` and `css-what` are fixed
only in a newer major, and no release of their parents asks for it yet. Both overrides stay because the parents
use a part of the API that did not change, and the docs build and the tests run on them:

- `glob` 9 to 13 → 14: the same named exports, still with a CommonJS build. `glob` 7 has another API, so its
  range is left out of the override.
- `css-what` → 8: the same `parse` and `stringify`, but published as an ES module only. Node 26 loads it through
  `require`. Whatever loads `css-select` or `cheerio-select` without Node's own loader (a bundler, a test runner)
  has to be checked before the next bump.

**`glob` 7 and `GHSA-c6wh-w8c3-cv3g` (added 2026-12-21).** The advisory lists every `glob` up to 14.0.5, so
Dependabot still matches the 7.2.3 that `@electron/asar`, `archiver-utils` 2 and 3 and `rimraf` 2 resolve. Its flaw
is in `src/ignore.ts`, which builds an absolute ignore pattern by pasting the root path into a pattern string; that
file arrived with the `glob` 9 rewrite. `glob` 7 compiles each `ignore` entry as written (`ignoreMap` in
`common.js`) and never pastes the root into it, so a root path with braces changes nothing there. The advisory is
medium, below the CI audit gate, so it is not listed in `ignoreGhsas`. Re-check when a `glob` 7 consumer is
replaced: one on `glob` 9 to 13 is already moved to 14 by the override.

**`parse5` 7 → 8, together with `hast-util-raw` (added 2026-12-23).** `cheerio` (1.2.0 is the newest) and its two
`parse5` 7 adapters do not ask for `parse5` 8 yet. They only use `parse`, `parseFragment`, `serializeOuter`, `Parser` and
`html`, which work the same in 8, and Node 26 loads the ES module through `require`. `hast-util-raw` 9.1.0 is another
case: it drives the tokenizer of `parse5` 7 by internal state numbers, so the second override moves it to 9.2.2, the
release written for `parse5` 8. Never raise one of the two without the other.

**`plist` 3 → 6 (added 2026-12-23).** Only the macOS packaging of the desktop apps uses it: `app-builder-lib` (which
pins 3.1.0 exactly, its newest release included), `@electron/osx-sign` and `@electron/universal`, through `parse` and
`build`. Version 6 is an ES module that Node loads through `require`, and it writes the same `Info.plist`. The one
difference is a key whose value is undefined: 6 leaves it out, 3 wrote the key without a value.

**`domutils` 2 and 3 → 4, with a patch (added 2026-12-27).** Version 4 no longer exports `isTag` and five similar checks,
which `cheerio`, `cheerio-select` 2.1.0 and `css-select` 4 and 5 call on every lookup: without them every `cheerio`
selector and the build error page of Docusaurus (`pretty-error`) throw `adapter.isTag is not a function`. The checks only
moved to `domhandler`, which `domutils` depends on, so `patches/domutils@4.1.2.patch` exports them from there again. The
other functions take the same arguments as before. Raising `css-select` to 7 below `cheerio-select` does not replace the
patch: `cheerio-select` calls its `_compileToken`, which 7 does not export.

The patch belongs to one version, so the override names `4.1.2` exactly: raise the two together. An install without the
patch file stops. `turbo prune` copies it for the images, and the API image, which installs from the whole lockfile,
copies `patches/` itself. Version 4 is an ES module only. Node 26 loads it through `require`, Jest does not. No Jest suite
needs it today: the mailer tries to load it for its mail preview, which we do not use, and goes on without it. The first
suite that does need it has to add it to the packages `apps/api/jest.config.js` compiles, next to `kysely`. Drop the
override and the patch when `cheerio-select` and `renderkid` release versions that take `domutils` 4.

### When there is no patched version at all

An override can only move a dependency to a version that exists. Some
advisories are published with `"patched_versions": "<0.0.0"` — upstream
has shipped **no** fix. No override can clear those, and the CI
`dependency-audit` gate (`pnpm audit --prod --audit-level=high`) hard-fails
on them like any other high.

For that case only, list the advisory in `pnpm.auditConfig.ignoreGhsas` in
the root `package.json`. The bar is both of:

1. `patched_versions` is `<0.0.0` (or the only "fix" is a major bump that
   breaks the consumer — see "When NOT to use overrides"), **and**
2. The vulnerable code path is not reachable with attacker-controlled
   input in our usage.

Current entries. The first two rows (struck through) are `image-size`, reached via
`apps/docs > @docusaurus/core > @docusaurus/mdx-loader`, and are kept for the record only — they
are no longer ignored; the next two are `extract-zip`, reached via `packages/plugins/opencode`;
then `http-cache-semantics` and `braces`; then the 21 `tar` 7 advisories of 2026-12-01/07 (struck through, no longer
ignored); the last row is `unzipper` (struck through, no longer ignored), reached via `exceljs` from `apps/web` and `packages/agent`:

| GHSA                      | Issue                                                                     | Why it's ignored                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ~~`GHSA-w3rx-r6r6-pgpr`~~ | ICNS parser infinite loop (event-loop DoS)                                | **Removed 2026-10-09** (fixed in 2.0.3). Was: runs only while **building** the docs site, over images committed to this repo |
| ~~`GHSA-5p2g-fcmc-qvqq`~~ | JXL/HEIF parser infinite loop (event-loop DoS)                            | **Removed 2026-10-09** (fixed in 2.0.3). Was: same path — no request-time, attacker-supplied image ever reaches it           |
| `GHSA-jmr9-qjv8-65gv`     | `extract-zip` unvalidated symlink traversal                               | No fix exists (2.0.1 is both the latest release and the vulnerable one) and the call site is hardened — see below            |
| `GHSA-7pqw-9j4j-h8q3`     | `extract-zip` write through a planted same-name symlink entry             | No fix exists (`patched_versions` is `<0.0.0`); same call site, same symlink vector — see below                              |
| `GHSA-ch52-4w7c-c8xp`     | `http-cache-semantics` `max-stale` cross-user cache disclosure            | No fix exists (`<=4.2.0`, `patched_versions` `<0.0.0`); no shared cache serves one user's response to another — see below    |
| `GHSA-vfj7-8cjw-p6xm`     | `braces` stack exhaustion on deeply nested patterns                       | No fix exists (`<=3.0.3`, `patched_versions` `<0.0.0`); every pattern is ours or the docs build's — see below                |
| ~~21 `tar` GHSAs~~        | `tar` 7 extraction: symlinks, PAX framing, CPU and memory exhaustion      | **Removed 2026-12-23** (packages are unpacked with `tar` 8 now), see below                                                   |
| ~~`GHSA-2756-j7rr-9464`~~ | `unzipper` `Extract` writes outside its target (string-prefix path check) | **Removed 2026-12-27** (`exceljs` runs on `unzipper` 0.12.5 now), see below                                                  |

**Removed 2026-10-09:** `GHSA-w3rx-r6r6-pgpr` and `GHSA-5p2g-fcmc-qvqq` (`image-size`) came out of `ignoreGhsas` — `image-size` 2.0.3 fixed both and the lockfile now resolves 2.0.4, inside `@docusaurus/mdx-loader`'s `^2.0.2`.

**On `GHSA-ch52-4w7c-c8xp`.** Added 2026-10-05. The advisory needs a cache
that stores one client's response and serves it to a different client that
sends `Cache-Control: max-stale`. Every consumer here is a private, outbound
client inside one process: `apps/docs > @docusaurus/core > update-notifier >
got` (the docs build's update check), `@ever-works/agent > check-links > got`
(item-health link checks, which call `got` without a `cache` option, so
`cacheable-request` never stores a response), and `@ever-works/agent > pacote >
make-fetch-happen` (the plugin installer's npm-registry cache, holding only the
server's own registry fetches). Nothing serves a cached response back to a
user. **Re-check trigger:** drop this entry when `http-cache-semantics` ships a
release above 4.2.0, or if anything starts passing a shared `cache` to `got` or
serving responses out of `make-fetch-happen`'s cache.

**Update 2026-10-09:** `http-cache-semantics` 4.3.0 now resolves this advisory (it is outside
`<=4.2.0`), and the `http-cache-semantics@<4.3.0` override moves every consumer to it. The entry
stays for now in case the advisory's range is widened to cover 4.3.x; drop it at the next sweep if
it is not.

**On `GHSA-vfj7-8cjw-p6xm`.** Added 2026-10-05. The advisory needs an
attacker-chosen glob pattern. `braces` 3.0.3 is reached through
`micromatch@4` from the Docusaurus build (`chokidar`, `fast-glob` via
`copy-webpack-plugin`/`globby`, `http-proxy-middleware`), which globs this
repo's own docs tree, and through `@ever-works/agent-pipeline-plugin >
bash-tool > fast-glob`, which bash-tool calls only for `uploadDirectory.include`
— an option our workers never pass (`createBashTool({ sandbox, destination })`).
The other runtime path that used to pull it in,
`apps/api > @nestjs-modules/mailer@2 > mjml > mjml-cli > chokidar`, is gone:
mailer 3 no longer installs the template engines as optional dependencies.
**Re-check trigger:** drop this entry when `braces` ships a release above 3.0.3
(or `micromatch` stops using it), or if any code starts passing a user- or
LLM-supplied pattern to a glob.

**Update 2026-10-27 — `extract-zip` is out of the tree.** On the owner's decision the OpenCode
plugin now unpacks zips with Electron's maintained drop-in fork, `@electron-internal/extract-zip`
(1.0.6), and `extract-zip` 2.0.1 (with `yauzl` 2.10.0, `fd-slicer`, `@types/yauzl`) is gone from
`pnpm-lock.yaml` (`pnpm why extract-zip` prints nothing). The fork takes no `onEntry` callback, so
the plugin's two guards below (zip-slip containment, symlink refusal) now run over the archive's
central directory BEFORE anything is written (`packages/plugins/opencode/src/utils/zip-entries.ts`),
plus a refusal of a backslash or NUL in an entry name, which the old zip reader enforced on its own.
The fork's README says it is internal to the Electron project and that untrusted archives are out of
its threat model; our archive is sha256-pinned to the release and the guards stay ours, so neither
point depends on the fork. The two `extract-zip` GHSAs stay in `ignoreGhsas` for now (no removal
without the owner's word): they now match nothing, and should come out so a future reintroduction of
`extract-zip` is reported again.

**On `GHSA-7pqw-9j4j-h8q3`.** Added 2026-09-13. The advisory needs the
archive to contain a symlink entry followed by a regular file of the same
name. extract-zip 2.0.1 calls `onEntry` before it writes the entry itself,
and our `onEntry` throws on any symlink entry (point 3 below), which
rejects the whole extraction before the link exists, so the follow-up write
has nothing to write through. On Linux, which is what the API and workers
run on, the plugin unpacks a `.tar.gz` via `tar`, and never calls
`extract-zip`. Same re-check trigger as below.

**On `GHSA-jmr9-qjv8-65gv` specifically.** The only consumer is
`packages/plugins/opencode/src/utils/binary-manager.ts`, which downloads an
OpenCode release archive and unpacks the binary. Three things make the
vulnerable path unreachable in our usage:

1. The archive is fetched from a pinned GitHub release and its **sha256 is
   verified** against the release's published checksum before extraction, so
   the bytes are not attacker-controlled without compromising the release
   itself.
2. `onEntry` rejects any entry whose resolved destination escapes the
   extraction root (the zip-slip guard, which predates this advisory).
3. `onEntry` now **refuses symlink entries outright**. That is the advisory's
   actual vector — an entry name can be perfectly benign while its link target
   points outside the tree, so the path check alone does not cover it. An
   OpenCode archive is a binary plus data files and never legitimately
   contains a symlink.

**Re-check trigger:** drop this entry the moment `extract-zip` publishes a
release above 2.0.1, or if the plugin ever extracts an archive whose source is
not checksum-pinned. Review at the next dependency sweep and no later than
**2027-02-15**.

**Removed 2026-12-23: the 21 `tar` 7 advisories.** No `tar` 7 release fixes them, nor `GHSA-p96f-8xj2-g85p`
(moderate), which this record had missed: the first fixed version is 8.0.0, or 8.0.2 for `GHSA-7c32-79xj-j3jp`. `tar` 7 was
shipped only below `@ever-works/agent > pacote`, and `pacote` still has no release on `tar` 8: 22.0.2, the newest, asks for `^7.4.3` and pipes
the package into the stream that `tar.x()` returned in 7.x. So the installers no longer use that step.
`packages/agent/src/utils/npm-package-client.ts` downloads and verifies a package with `pacote.tarball()` and unpacks it
with our own `tar` 8. Two overrides move the copies nobody calls any more: `pacote>tar`, and
`node-gyp@>=13.0.0 <13.2.0` below `pacote > @npmcli/run-script` (13.2.0 is the first `node-gyp` on `tar` 8).

- **Never call `pacote.extract`**, and never give `pacote` a folder or a git repository: those are its only uses of `tar`,
  and with `tar` 8 they fail (`TypeError: this.dest.on is not a function`). `manifest()` and `tarball()` of a registry
  package do not touch it.
- **The Trigger.dev worker image installs `pacote` and `tar` itself**, outside this lockfile
  (`packages/tasks/trigger.config.ts`). There `pacote` still brings its own `tar` 7, which nothing calls.
- **`electron-builder` 26 runs on `tar` 8 through `app-builder-lib>tar`.** It packs `.tar.gz` targets and unpacks its own
  downloaded tools with it, and both calls give the same result with `tar` 8. `@electron/rebuild>node-gyp` moves the copy
  below `@electron/rebuild`, which never runs because both desktop apps set `npmRebuild: false`. Check both overrides
  when `electron-builder` 27 is released: it asks for `tar` 8 itself.
- **`tar` 7 is out of the lockfile (2026-12-27).** Its last two users were the `trigger.dev` 4.9.3 CLI and `giget` 1 (below
  `trigger.dev > c12`): Dependabot reports them, `pnpm audit --prod` does not. `trigger.dev>tar` and `giget@1>tar` move
  both to `tar` 8. The CLI only writes archives with `create()`, `giget` only unpacks one with `extract()`, and they give
  the same files as on `tar` 7. `trigger.dev` 4.9.7 and later ask for `tar` 8 themselves, but from 4.9.6 on `deploy` first
  asks the server for a deploy key and stops when a self-hosted server is too old to know that request. Drop both
  overrides with that upgrade, server first.

**Re-check trigger:** drop `pacote>tar` and the `node-gyp` override when `pacote` releases a version on `tar` 8.

**Removed 2026-12-27: `GHSA-2756-j7rr-9464` (`unzipper`).** `exceljs` 4.4.0 is the newest release and asks for `unzipper`
`^0.10.11`; the fix is in 0.12.5, a breaking 0.x line. The override `exceljs>unzipper` takes it. `exceljs` calls only
`unzip.Parse({ forceStream: true })`, in its streaming reader, and that reads the same files on 0.12.5.

Forcing 0.12 alone broke the web production build (#3615, reverted the same day): `unzipper` 0.12 requires
`@aws-sdk/client-s3` inside `Open.s3_v3`, which nothing here calls. A bundler that cannot find that SDK stops, and one that
finds it (the storage plugins bring it into a full checkout) takes all of it in. So each bundler that sees `exceljs` leaves
the module out, and **a new one has to do the same**:

- Next: `serverExternalPackages: ['exceljs']` in `apps/web/next.config.ts`. The browser bundle takes the prebuilt file of
  `exceljs`, which has no `unzipper` in it.
- Trigger.dev: `build.external` in `packages/tasks/trigger.config.ts`.
- The internal CLI's esbuild: `external` in `apps/internal-cli/build.js`.

**Re-check trigger:** drop the override and the three entries when `exceljs` releases a version that needs neither.

Ignores are a bigger hammer than overrides: they silence the advisory
everywhere in the workspace, including a future path where the package
_is_ reachable. Re-check them on every sweep and drop each entry the
moment upstream publishes a fix (then patch it with a normal override).

## Implementation

The whole mechanism is a single block in the root `package.json` —
no scripts, no CI integration, no extra tooling. `pnpm install`
applies overrides automatically; `pnpm.lockfile` records the
resolved versions for reproducibility.

We rely on:

- **pnpm's versioned override syntax** to scope each override to a
  specific range, so we don't force-bump packages that aren't
  vulnerable.
- **The lockfile** (`pnpm-lock.yaml`) to ensure all developers and
  CI converge on the same resolved versions.
- **Dependabot security alerts** as the source of truth for which
  packages need overrides.

## Why this and not the alternatives

### Why `pnpm.overrides` over `npm overrides` / Yarn `resolutions`

We're already on pnpm — those alternatives don't apply. pnpm's
override syntax is the workspace-aware version of the same mechanism.

### Why not fork the dependency

For most CVEs, the upstream fix is a patch release away. Forking
adds a maintenance burden that scales linearly with the number of
patched packages — the override block stays at zero maintenance once
written.

We'd consider forking only if:

- The package is unmaintained (no fix coming).
- The fix requires a behaviour change we have a strong opinion about.
- The package is small enough to fork and maintain in-tree.

None of those apply to any current override.

### Why not patch-package / `pnpm.patchedDependencies`

Patches are great when the fix is **a code change to the dep**.
Overrides are right when the fix is **a version bump**. Most CVEs in
our tree are version-bump fixes — the upstream maintainer fixed it
in a later release, the issue is just that some intermediate
package hasn't updated its peer dep yet.

We'll switch to a patch when:

- The fix isn't in any released version yet.
- We've been waiting > 30 days for upstream.
- The version with the fix dropped something its consumers still
  need, and a line or two brings it back.

One patched dependency today: `domutils` 4.1.2, for the third
reason (see its note above).

### Why not just bump the direct dependency

When we can, we do — it's strictly better than an override because
it doesn't accumulate the "this is here because of CVE-XYZ" memory
cost. But many of our direct deps cap their transitive ranges in
`package.json` peer constraints — bumping them requires bumping the
direct dep itself (often a major), which is its own validation
exercise.

The override block is the bridge: ship the safe version
**immediately** to clear the alert, queue the proper direct-dep
upgrade as a follow-up, then drop the override when the direct-dep
upgrade lands.

## Consequences

### Positive

- One PR can clear multiple CVE alerts in minutes rather than
  separate dep-upgrade PRs each with their own validation.
- Transitives stay current automatically across the workspace —
  every `pnpm install` re-applies the rules.
- The override block is a transparent record of "what's being
  patched" — easy to audit, easy to remove.

### Negative

- Overrides are global and wholesale. A bad override breaks every
  consumer of the package in the workspace. We hit this once already
  (path-to-regexp + Docusaurus).
- Versioned overrides are easy to write incorrectly — the syntax is
  subtle (`@<X.Y.Z` vs `@>=A.B.C <X.Y.Z`) and pnpm errors are
  cryptic.
- An override silently caps the dep at `>=safe-version` even when
  the original consumer would have happily picked something newer.
  Periodic cleanup is required.

### Mitigations

- **Always rebuild the docs site after adding an override.** The
  Docusaurus build is the canary — it pulls in the most third-party
  code in the workspace and surfaces breakage fast.
- **Always run the full test suite after adding an override.**
  Especially the agent package, which exercises the most diverse
  transitive surface.
- **Document non-obvious overrides** with a comment in `package.json`
  (when JSON5 is allowed) or a one-line note in the commit message.
- **Periodic sweeps** — every couple of months, run `pnpm why <pkg>`
  on each override and drop the ones whose direct-dep
  consumers have caught up.

## Lessons Learned

- **path-to-regexp**: forced `>=8.4.0` to clear a CVE; Docusaurus 6
  uses the v6 API; build broke with `(0, path_to_regexp.default) is
not a function`. Resolution: drop the override, wait for the
  Docusaurus 7 upgrade. The takeaway: **major-version overrides on
  packages with API changes are not safe**, even when the lower
  bound is correct.
- **Em-dash slug collisions in markdown**: unrelated to overrides
  but discovered during the same session — Docusaurus collapses
  some Unicode dashes differently in slug generation. Always run
  the docs build after content changes too.
- **CRLF warnings on `git status`**: some files show as modified
  with CRLF warnings but no actual diff content. These are noise
  from the platform line-ending normalization, safe to ignore when
  staging a commit but easy to confuse with real changes.

## Related

- Root `package.json` — the canonical override block
- `pnpm-lock.yaml` — the resolved versions
- [`architecture/deployment`](../architecture/deployment.md) — env
  pins and Docker image build flow that consume the locked tree
- [GitHub Dependabot alerts](https://github.com/ever-co/works/security/dependabot)
  — source of truth for which CVEs need handling
- [`decisions/001-pipeline-checkpointing`](./001-pipeline-checkpointing.md)
- [`decisions/002-trigger-worker-callback-channel`](./002-trigger-worker-callback-channel.md)
