# Contributing

Use Node.js 22.23.4+ or a compatible Node.js 24 release. Local builds and CI use pnpm 12.30.1
from the root `packageManager` field.

```bash
pnpm install --frozen-lockfile
pnpm run validate
```

`pnpm run lint` checks every file with [Pawl](https://pawl.santi020k.com), which runs Biome with
the shared `@santi020k/pawl-policy`, and `pnpm run lint:fix` applies its safe fixes and formats.
Change rules only in `pawl.config.ts`, then run `pnpm exec pawl sync` and commit the generated
`biome.json`. `pnpm run lint:spell` checks spelling with [Tilde](https://github.com/santi020k/tilde);
accept a project word with `pnpm exec tilde ignore <word>`.

Keep renderers project-neutral. New behavior should include tests and documentation.

The package runtime remains Node.js 22.18+. Contributor tooling requires the newer patch release.
The package compiles with TypeScript 7. The website keeps TypeScript 6 because `astro check` does not
support 7 yet.
Keep Node types aligned with the oldest supported runtime. Satori 0.67 supports native ESM and
ships the patched compression dependency. Recheck the scoped overrides in `pnpm-workspace.yaml`
when updating tooling. Workspace overrides do not apply to npm consumers.

The docs use Lumen 6 and the shared Santi020k theme's self-hosted Inter typography. Import Astro
components from `@santi020k/lumen-astro/components/*` so each route loads only the styles it needs.
Keep the runtime in the base layout and use public slots for styling. The navigation includes
a keyboard-accessible menu on mobile. Light mode uses deeper green accents for contrast.
Keep package presets brand-neutral; site-specific brand artwork belongs in `apps/web/og.config.mjs`.
Edit the shared OG mark in `apps/web/scripts/brand.mjs`. Run
`pnpm --filter @santi020k/og-web run generate:brand` to rebuild the website icon, adaptive favicon
and both README banners. `pnpm --filter @santi020k/og-web run generate:og` then builds `favicon.ico`, the app
icons, `site.webmanifest` and the social cards from `icon.svg`. The website build runs both.

Website page definitions live in `apps/web/site.mjs`. They drive titles, descriptions, route-specific
social cards, schema requirements, and the generated route manifest. The head consumes fingerprinted
manifest URLs so regenerated cards get new public URLs. Gallery examples remain separate.
Every website build runs `audit:site` against final HTML, sitemap, robots, unique images, and the
manifest before compiling the Cloudflare function. Public build variables participate in Turbo
cache keys. Recheck rendered docs anchors, reduced motion, and back-to-top after navigation edits.

Cloudflare Pages serves directory routes with a trailing slash. Keep Astro's trailing-slash policy,
shared page definitions, and internal links aligned. The website audit additionally requires an
exact canonical match to each built HTML route; normalized route coverage alone misses this issue.
A pull request that changes the package for its users adds a change file with
`quality release add patch|minor|major --message "..."` (see `.changeset/README.md`). The release
workflow starts after every successful CI push run on `main`. While change files wait, `quality
release pr` prepares the next version and changelog on `release/next`; once that pull request
merges and CI passes, `quality release publish` publishes the version npm does not have yet, then
tags it and creates the GitHub release. The release job pins npm 12.2.3 (compatible with its
Node.js 22 runtime) and publishes directly through GitHub OIDC with provenance. Its npm trusted
publisher must match `santi020k/og`, workflow `release.yml`, and environment `release`, with direct
publishing allowed. No npm token is injected.

## Affected CI checks

`pnpm run ci:check` uses Git's merge base with `CI_BASE_SHA` and `CI_HEAD_SHA` to
select website-only checks for ordinary pull requests. Website source, assets,
functions, and tests still run their complete tests, type checking, production
build, site audit, and function build, with the OG package built first. Dependency
auditing and selector regression tests always run, and the Node.js 22 job runs Pawl,
Tilde, actionlint and Astro Doctor once through `quality check`.

Package changes, shared configuration, unknown paths, incomplete history, pushes,
and release branches use the full `validate` gate on both supported Node versions.
The packed Astro, Next.js, and Node consumers run whenever package validation is
required. `pnpm run ci:check --full` forces the complete local gate; the release
workflow also retains its full validation and published-package consumer checks.
Local selection includes staged, unstaged, and untracked files when the head is
`HEAD`; explicit commit SHAs compare only committed changes. Renames include both
paths, and missing history falls back to full validation.

### Rollout benchmark

On macOS arm64 with Node 22, a website-source edit reduced the local `ci:check`
gate from 22.06 s to 15.36 s with separate empty Turbo task caches (30.4%). Two
warm runs per mode had medians of 3.07 s full and 2.87 s affected (6.3%); warm
savings were small and varied between runs. Both modes included dependency audit,
selector tests, spelling, and complete website validation. Installation and the
separate Node 24 and packed-consumer jobs were excluded. Compiler caches were
prewarmed equally and remote caching was disabled. These are local task timings,
not end-to-end GitHub Actions durations.

The private `ci:web` task retains its OG build dependency in Turbo's cache key.
A regression test verifies that changing core source invalidates the website task,
even when only website validation is selected.

## Quality

`.quality-version` pins the [Quality](https://quality.santi020k.com) release, and
`quality.yml` lists the checks. `quality check` runs Pawl, Tilde, actionlint, Astro
Doctor, the package and website gates, the generated-card check, and `santi-og audit
--json --compact` against the built website. `quality stack check` compares the
santi020k tools with the versions Quality recommends. Run `pnpm run hooks:install`
once: the pre-commit hook checks changed files with Pawl, the commit-msg hook runs
`quality commit check` with the rules in `.commitlintrc.json`, and the pre-push hook
runs the full CI checks, dependency audit, website build and metadata checks, and
packed consumer tests. Use `quality ci local` to run that hook before pushing.
`pnpm commit` writes a message with Commitprompt. Pull
request titles follow the same rules, because the squash commit takes the title.

CI pins the shared Quality Actions to an immutable release commit, and the local
`setup-quality` Action installs the checksum-verified release in `.quality-version`.
`quality-impact.json` records package, website, consumer and security boundaries. CI
records shadow plans in parallel; it still executes the existing qualified
website-only classifier and full release checks. Unknown paths, shared configuration,
unavailable history and release events use full validation. The required aggregate
rejects failed, cancelled or skipped jobs.

The shared setup persists Turbo task outputs with operating-system, architecture,
resolved Node/pnpm and source-revision cache isolation. Turbo hashes package inputs,
the lockfile and the website's public configuration; generated Cloudflare function
outputs are restored with the website. Live dependency audits and production URL
inspection remain outside the task cache. Scheduled inspection reuses the package
build through Turbo while fetching every target again. Production deployments
remain serialized and are no longer cancelled midway by a newer push. The CI push run
on `main` calls `deploy-web.yml` only after its required checks pass. There, `quality
deploy plan` compares the website with its last recorded deployment, skipping the files
that `deploy.ignore` in `quality.yml` lists, and `quality deploy run` builds, deploys and
checks the `web` target. The shared `inspect-metadata` Action then inspects the live
pages in the sitemap.

Run `QUALITY_BINARY=/path/to/quality node --test packages/og/tests/quality-impact.node-test.mjs`
for actual CLI policy fixtures. Before release, run `pnpm validate` and the existing
packed/registry consumer gates. No hosted timing or deployment improvement is
claimed from local validation. Recovery is to revert these workflow/cache changes
and run full validation; no secret, data or published-tag migration is required.

Persisted Turbo task hashes include `QUALITY_TASK_RUNTIME`, captured after setup
from the actual Node and pnpm versions, platform, and architecture. This prevents
a broad cache restore from reusing outputs after a runtime patch changes, even
when the declared Node selector remains unchanged. Local runs without that
variable use a separate task identity. Shared workflow, spelling, and impact-policy files
also invalidate task hashes because package regression checks consume those root files.
Cache regression tests exercise real Turbo hashes and verify runtime exports in every
cached workflow.

The workspace overrides selected Miniflare dependencies, the CSS selector packages behind Astro's SVG
optimizer, and the parsers that Astro Doctor and Pawl's Solid rules request. Each one replaces a
version with a published advisory; drop it once its parent asks for a patched version. Remove version-specific exceptions from the pnpm release-age policy once the corresponding
packages have been on the registry for a full day.
