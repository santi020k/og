# Consumer review for 2.0

**December 15, 2026 · `release/v2.0.0` at `f24680b` compared with `v1.2.2`.**
Use the major to protect workspace install policy and reject ambiguous routes. Keep existing public
image names, manifest version 1 and CLI result shapes. The [stability contract](packages/og/STABILITY.md)
requires a documented migration and at least one minor release of deprecation before API removal.
Results below distinguish the committed code from snapshots of concurrent work on this branch.

The parent directory contained 31 independent sibling repositories, excluding symlinks, extra
worktrees and build output. **19 depend on OG** across 20 package manifests, all on 1.x.
Of those repositories, 18 have generation configs, 16 have audit configs and 14 enable
`cacheBust`. The 15 tracked public manifests contained 1,953 route entries, including the
website's v5 tree. The same page can appear in more than one manifest.

## Implementation on the release branch

The findings below describe the original review. The working tree now preserves workspace install
policy, validates and indexes version 1 manifests, reserves both manifest paths, tracks literal
preset inputs and draws raster text with the selected font. It also shares source digests per run.
Filename escaping, filtered aggregate counts, workspace source identities, social copy overrides,
language-aware alternate checks and cards on noindex pages are opt-in.

The reader round-tripped all 15 tracked manifests. On temporary copies of the 19 consumer workspaces,
the upgrade preview matched the applied edits and a repeat produced no changes. Exact manifest
copy matching passed on all 850 indexable Lumen pages with its 65-character title budget.
See the [2.0 migration guide](packages/og/docs/migrating-existing-projects.md#upgrading-from-1x)
for behavior changes and rollout steps.

## Release risks and regression checks

### 1. Protect untracked files when output directories move

In a temporary project I generated `old/x.svg`, placed an unrelated `new/x.svg`, changed
`outputDirectory` to `new`, removed the card and ran with `clean: true`. At `f24680b`,
[cleanup](packages/og/src/generate.ts) deleted **the unrelated file** and left the tracked one.
It used the saved base directory only when a named directory disappeared. Coolstead and Dep Beacon
both use named destinations for legacy public aliases.

**Verified in the pending fix.** The generation tests passed for default and named directory
moves and reused paths. Retain the recorded base inside the project root, protect all active
destinations even when their keys change and skip legacy deletions with an unknown location.

### 2. Fingerprint the local assets that presets actually render

Replacing a local logo or cover at the same path left `check` reporting `stale: []`. Generation
skipped the PNG. A forced render changed the bytes but retained the same `?v=` URL. Astro Doctor
and commitprompt supply logos without sources. Auth and Coolstead list them manually.

**Partly verified in the pending fix.** With three cards, changing the shared logo regenerated
its two users. Changing a cover or a logo override regenerated just its own card. The URLs
changed and repeat checks were clean.

One valid filename regressed. The [preset adapter](packages/og/src/presets.ts) passes inferred
paths through [source glob expansion](packages/og/src/sources.ts). A real `cover[1].svg` rendered
at `f24680b` but failed with `source glob matched no files` in the snapshot. Treat inferred paths
literally. Test with both `cover[1].svg` and `cover1.svg` present so the wrong file cannot silently
control the fingerprint. Preserve glob expansion for explicit source patterns.

### 3. Make preset font selection visible in raster output

The website reported this in `docs/upstream-improvements.md`. The config in
`fenix/apps/web/og.config.mjs` points system font discovery at a bundled font to work around it.
With a short single-line title and the same uninstalled family name, Inter and Montserrat produced
different SVGs but byte-identical PNGs. [Font measurement](packages/og/src/typography.ts) uses
the selected file, while the raster path relies on embedded CSS.

Render preset text from the same font used for layout, for example with glyph outlines. Test
different files with identical line breaks and repeated renders on a host without either font.
Bump the preset cache version and review representative cards. Pixel changes alone do not
require a public API break.

## Breaking changes worth making in 2.0

**Preserve install policy by default.** I ran `upgrade --to 2.0.0 --json` twice on temporary
copies of all 19 consumers' package and workspace manifests. On the first pass,
[upgrade](packages/og/src/upgrade.ts) added an unversioned `minimumReleaseAgeExclude` entry in
7 repositories. Quality and the website already had version-specific exceptions. Of 15 rewritten
workspace files, 13 lost comments. Every second run reported zero changes.

Keep existing exceptions intact and make any new exception an explicit choice scoped to the
target version. Update the [CLI contract test](packages/og/tests/cli.test.mjs) and upgrade guide.
A dry run and comment-preserving YAML edits can ship independently.

**Reject ambiguous manifest routes before writing.** [Creation](packages/og/src/route-manifest.ts)
accepts both `/docs` and `/docs/` with distinct outputs. Lookup returns the first image for both.
No tracked manifest contained this collision. Compare normalized paths and report both inputs
so callers can merge duplicate definitions or choose distinct routes. Preserve serialized keys.
Lumen indexes by the exact canonical pathname.

### Compatibility checks for the audit changes in progress

- On Lumen's local build, 283 of 850 indexable titles differed from the manifest under the
  committed audit parser. The pending HTML parser matched all 850 titles and descriptions.
  Document decoded fields and remove redundant decoding in Lumen's `apps/docs/scripts/seo-rules.mjs`
  and `generate-og-images.mjs` when adopting them. Test that literal escaped text decodes once.
- The committed audit passes a directory with zero HTML files. Treating that as an error by
  default changes CI exit status. Document how to check the build directory and exclusions.
- Keep launch checks and exact copy matching opt-in. With local builds, site URLs and full
  manifests, the pending launch mode reported zero errors across Astro Doctor, Between
  Contractions, Dep Beacon and Lumen. Its 60-character title limit gave Lumen 104 warnings.
  All 850 titles fit Lumen's own 65-character limit in `apps/docs/src/lib/seo.ts`.
- Requiring `NextCompatibleMetadata.other` would break callers that construct this exported
  type. Keep it optional on the interface while returning `twitter:url` from `toNextMetadata`.

## Defaults to keep until consumers can migrate

- **Aggregate scope.** In a four-entry test, [archives](packages/og/src/content.ts) received
  one accepted entry. `aggregate` also received a draft, a filtered entry and one skipped by
  the mapper. The website filters drafts again when counting technologies. The
  [existing test](packages/og/tests/presets.test.ts) expects all entries. Add a selected-entry
  option first. Changing the default would change counts and published archives.
- **Image filenames.** [pathnameOutput](packages/og/src/composition.ts) maps both `/a/b` and
  `/a--b` to `a--b.webp`, and both `/` and `/index` to `index.webp`. An already escaped
  `C%23` becomes `C~2523`. Lumen and the website decode segments themselves. Offer an opt-in
  encoding that escapes separators and reserves the root name. Preview old and new paths before
  switching and retain unambiguous aliases for published URLs.

## Improvements that preserve the public API

- **Parse and index imported manifests once.** The website maintains a schema in
  `src/data/og-manifest.ts`. Astro Doctor, commitprompt and Quality reconstruct typed images in
  `generated-social-image.ts`. Roadscore scans routes for alt text. Expose a validated reader and
  lookup for the complete route. Of the tracked entries, 13 have primary images in multiple
  formats and 59 have aliases. For one WebP lookup per Lumen route, five local runs took
  260–297 ms with the current selector and 0.7–1.0 ms with a normalized map including
  construction. This measures lookup time only.
- **Reuse shared source reads within one run.** Lumen's 850 cards each declare the same
  13 files in `apps/docs/scripts/generate-og-images.mjs` and its renderer. Bound concurrent
  reads, preserve fingerprint order and discard the read cache between runs.
- **Support portable workspace inputs.** Coolstead and Dep Beacon include `../../pnpm-lock.yaml`
  from an app root. Copying an equivalent workspace made an unchanged card stale because
  [external source identities](packages/og/src/hash.ts) include absolute paths. Allow a separate
  source identity root while retaining the existing write and cleanup boundaries.
- **Allow intentional differences between search and social metadata.** The website overrides
  the HTML title and PostLens rewrites social descriptions. Add optional social copy fields
  shared by HTML and Next.js. Let audits distinguish a built `noindex` page with a card from a
  missing route. Between Contractions currently removes `/feedback/` from its audit manifest.
- **Validate language and URL together.** PostLens uses `createLocaleAuditHrefs`. Swapped English
  and Spanish links pass a URL-only check. Add pair matching alongside `expectedHrefs`. Test
  `requireXDefault` with zero links, which currently produces no finding for Roadscore's rule.

## Migration checks

- **Use the intended CLI.** Sixteen consumers declare OG only in nested packages. The
  [upgrade guide](packages/og/docs/migrating-existing-projects.md) assumes a root binary, which
  may be absent or still at 1.x. Document invoking the target CLI with an explicit workspace
  root, then running each project's own generation and check scripts. Lumen builds HTML first.
- **Compare before regeneration.** The website's four Satori test layouts rendered repeatably
  under both versions. Between 6.77% and 18.13% of decoded WebP pixels differed across versions,
  enough to fail its zero threshold. Review the images before updating baselines. The generator
  version also changes fingerprinted URLs even for identical pixels. Rebuild metadata together
  with cards and manifests. Include a font-backed raster case in the packed consumer suite.
- **Keep automation readable by 1.x consumers.** Quality's `parse_santi_og_json` in
  `crates/quality-cli/src/diagnostics.rs` only reads strings in `stale`. Put richer diagnostics
  in a separate optional field.

## August 2026 review and pre-1.0 history

The following sections record the August 24 audit and the resulting 0.7 through 0.9 work.
Earlier migration notes remain in [improvement.md](improvement.md).

### Audit coverage

The audit covered 24 sibling directories, including package manifests, workspace catalogs, Open
Graph generators, metadata layouts, structured data, SEO validators, dynamic image endpoints, and
AI-readable documentation outputs.

- Existing library adopters: ContracTrack, Astro Doctor, commitprompt, Cult, eslint-config-basic,
  Lumen, PostLens, santi020k-theme, santi020k.com (`website`), and workspace-organizer.
- Projects with independent Open Graph or metadata implementations: aaronmgz, Coolstead, Dep
  Beacon, Difftale, Fenix, the `lumen-production-cleanup` worktree, Quality, and Roadscore.
- Directories without a relevant website image pipeline: `_to_delete`, extensions, homebrew-tap,
  observatory, and santi020k-way. Observatory catalogs the package but does not consume its image or
  metadata APIs.

### What was implemented in 0.7

- Portable hreflang page alternates and Next.js `alternates.languages` output.
- Locale-matrix helpers that derive metadata and audit expectations from the same route topology.
- Fetch-compatible runtime image responses for Astro endpoints and other standards-based runtimes.
- Pinned remote preset images with SHA-256 verification, size and timeout limits, atomic writes, and
  content-addressed local caching.
- A typed trusted SVG decoration slot for retaining preset typography and layout while adding a
  product-specific diagram or visual.
- Reusable `og.audit.config.*` files so local and CI audits share project policy.
- `llms.txt`, compatibility-copy, per-route Markdown, and `llms-full.txt` coverage auditing.
- Audit summaries grouped by shared issue code and severity.
- Event, FAQPage, ImageObject, Offer, and WebPage Schema.org recipes in addition to the existing
  open recipe mechanism.
- Workspace-aware upgrades across root and nested npm, Yarn, and pnpm manifests plus pnpm catalogs.

### What the sibling projects taught us

#### Static generation and runtime rendering need the same renderer contract

Most projects generate cards before a framework build, while aaronmgz prerenders an Astro image
endpoint. Both paths use the same data-to-bytes operation. The reusable boundary is therefore a
standards-based response helper around `OgRenderer`, not an Astro-only endpoint abstraction.

#### Localization needs one route matrix

Localized sites repeat canonical, hreflang, locale, and route-prefix logic. Metadata and
auditing drift when each surface rebuilds that matrix independently. Locale helpers now accept both
neutral and already-localized routes and feed portable HTML, Next.js metadata, and built-site audit
expectations.

#### Remote images are safe only when content is pinned

CMS-friendly remote covers are useful, but fetching an unversioned URL during a build breaks
determinism and caching. A URL, MIME type, and expected SHA-256 digest make the remote input an
explicit build dependency. The verified bytes can then be cached and embedded like a local asset.

#### Presets need narrow composition, not unlimited templating

Quality and several product sites keep bespoke diagrams while repeating typography, background,
and card framing. A single trusted SVG visual slot covers that case without turning the preset API
into a general template engine or moving product branding into the core package.

#### Audits should cover crawler and agent-facing artifacts

Quality validates `llms.txt`, a singular compatibility copy, route Markdown, and a full aggregate in
the same post-build script as social metadata. These files are part of the deployed documentation
contract. A site-wide audit rule consolidates the mechanics while callbacks retain each project's
route-to-Markdown policy.

#### Workspace upgrades must follow declared workspace topology

Several consumers place `@santi020k/og` only in nested app manifests. Scanning declared npm/Yarn
workspaces and pnpm package patterns is more accurate than recursively rewriting every
`package.json`, avoids examples and excluded workspaces, and keeps the reported changed file paths
reviewable.

### What was validated for 0.8

- The portable Next.js adapter and locale route matrix support statically generated Spanish and
  English routes.
- The documentation site exercises a commit-pinned, digest-verified remote image during a real
  build.
- The published export surface and root runtime exports are locked by contract tests.
- The complete suite targets Node.js 22 and 24, and the packed artifact builds in the Next.js
  consumer rather than relying on workspace linking.
- Live inspection is portable across programmatic use, the localhost CLI, and the hosted checker,
  while hosted callers retain responsibility for DNS- and egress-aware URL authorization.

### What 0.9 closes before 1.0

- Preserve the build-time dependency model: the package remains a development dependency for
  static generation, and the renderer toolchain is not part of the deployed static application.
- Protect the hosted checker with same-origin enforcement, server-validated single-use Cloudflare
  Turnstile tokens, stricter DNS response validation, bounded fetches, and the Workers public-network
  egress boundary.
- Build registry-independent plain Node.js, Astro, and Next.js consumers from the packed candidate,
  then repeat the same builds from the exact npm artifact before tagging the release.
- Upgrade outdated dependencies to the latest stable versions compatible with Node.js 22 and 24
  and the existing peer graph instead of forcing incompatible next-major tooling.
- Consolidate historical branches into the authoritative release line and make the final acceptance
  criteria executable and reviewable.

### Possible next improvements at the time

- Add ETag generation and conditional-request helpers to runtime responses when multiple consumers
  repeat that policy; cache-control remains caller-configurable today.
- Parse Markdown links structurally in the llms audit instead of using exact substring checks, and
  optionally validate outbound links without making network access part of the default audit.
- Add a generated JSON Schema for `og.config.*` and `og.audit.config.*` after the public contracts
  stabilize, enabling editor completion without importing the package.
- Extend the preset visual slot only from repeated consumer evidence—for example, a separately
  clipped screenshot slot or small badge row—rather than exposing arbitrary layout internals.
- Add an offline-only remote-image mode and an explicit cache-pruning command that removes only
  content-addressed files no longer referenced by current configs.
- Add an adoption-report command that inventories sibling or workspace projects, distinguishes
  shared mechanics from retained product policy, and measures generated cards, audited routes, and
  removable orchestration without mutating consumers.
- Extend adoption from the completed Quality and aaronmgz pilots only when another
  consumer exposes a repeated contract gap; avoid adding framework-specific adapters without that
  evidence.
- Keep single-image product sites such as Coolstead, Difftale, Fenix, and Roadscore on simple static
  assets unless per-route cards or repeated validation provide enough value to justify adoption.
