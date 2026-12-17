# Changelog

## 2.0.0 - 2026-12-16

- Redesign the `simple`, `article`, `docs` and `product` presets with larger type, balanced titles
  and new artwork. Cards regenerate once with preset version 8.
- Add `cover`, `code`, `stats`, `quote`, `profile` and `event` presets, and optional `author`,
  `meta`, `code`, `stats` and `event` card data.
- Add `release`, `screenshot`, `compare`, `chart`, `bento` and `poster` presets, with `release`,
  `address`, `compare` and `chart` card data, and a `beams` background pattern.
- Add seven named themes, per-card `theme`, background `pattern` and translated `labels`.
- Add project layouts with `preset.layouts` and measured text tools. Export `presetThemes` and
  `presetVariants`.
- Reflow presets for square, portrait and banner sizes instead of stretching them.
- Add `santi-og init --preset` and `--theme`.
- Reject unknown preset variants with the list of valid names. Stop treating line breaks and
  repeated spaces in copy as truncated text.
- Fix the website header cutting through content while scrolling, and add theme and size galleries.
- Add `audit --launch` for indexable routes, crawl access, production URLs, metadata conflicts,
  snippets and local OG and X images. Add `--fail-on-warnings` to audit and inspect.
- Parse final HTML consistently, decode entities once and reject empty builds. Emit `twitter:url`
  through the Next.js adapter and test the launch checks on exported Astro and Next.js sites.
- Track effective local preset logos and covers, support literal `renderer.sourceFiles`, and
  keep cleanup tied to recorded output locations when directories move.
- Rebuild cards when a local module or literal file loaded by the config changes, or a preset option does.
  `check` used to report them as current. Add `configFile` for scripts that call `generate()`.
- Validate imported version 1 manifests with `parseRouteManifest` and index full routes and images
  for `getRouteManifestRoute` and `getRouteManifestImage`. Reject ambiguous routes and output
  collisions with either manifest before writing.
- Shape preset raster text with the selected font and weight. SVG output keeps selectable text.
- Keep previous cards until their replacements are written. Cleanup leaves files that another tool has
  replaced or that the project now uses as inputs.
- Match percent-encoded URLs to built folders with non-ASCII names in audits. Read robots directives
  from the body and crawler names in `X-Robots-Tag`.
- Preserve shared YAML anchors and support aliased catalogs when upgrading pnpm workspaces.
- Skip directories when tracing worker sources, so renderers can use a directory as a base URL.
- Add an experimental `@santi020k/og/takumi` renderer for HTML, JSX-shaped and node templates. It needs
  the optional `@takumi-rs/core` and `@takumi-rs/helpers` packages.
- Render up to four preset cards at a time by default and reuse repeated text measurements. Output is
  unchanged. Set `concurrency: 1` if custom layouts or decorations share state between cards.
- Parse strings passed to `html()` in one step. Large embedded images no longer take seconds or minutes.
- Download a pinned remote image once when several cards request it together.
- Share file digests within a generation. Configure `cache.sourceRoot` for workspace inputs.
- Add optional `encoding: 'escaped'` filenames and `aggregateScope: 'selected'` for content counts.
- Separate social copy from document metadata with `socialTitle` and `socialDescription`. Validate
  the Open Graph type in JavaScript. Support `allowNoindexCards` and language-aware `expectedAlternates`.
- Preview upgrades with `--dry-run`. Preserve pnpm workspace comments and install policy by default.
  Use `--allow-new-release` for an explicit exception scoped to one version.
- Update the project website to Lumen 6 and use the landscape logo on the site, icons and social cards.
- Update Satori to 0.65, Fontkit to 3.1, Sharp to 0.35.6 and Inter to 5.3.2. The Satori adapter now
  uses native ESM and skips system font discovery when rasterizing outlined artwork.
- Satori now adds padding to element sizes and paints absolutely positioned elements above static content.
  [Check custom Satori templates](docs/migrating-existing-projects.md#check-custom-satori-templates)
  before upgrading.
- Accept valid AVIF images when downloading and reusing pinned preset assets. Reject mislabeled bytes.
- Make repeated `santi-og upgrade` runs succeed without rewriting current manifests or catalogs.
- Rebuild cached cards once and refresh versioned image URLs. See the
  [upgrade guide](docs/migrating-existing-projects.md#upgrading-from-1x).

## 1.2.2 - 2026-10-25

- Make source fingerprints relative to the configured project root so copied checkout caches and
  versioned image URLs remain stable. Preserve source identity, content and output integrity checks;
  existing caches regenerate once when adopting the portable fingerprint format.

- Select website-only pull-request checks with the existing Turbo task graph while preserving
  complete release validation and dependency-aware cache invalidation. Keep website function tests
  in validation and refresh compatible development security dependencies.

- Adopt Quality v2 shadow impact planning and persistent toolchain-isolated task caches,
  preserving fresh security and production metadata checks and full release qualification.

## 1.2.1 - 2026-10-12

- Remove the beta consumer from production metadata monitoring and project audit notes.
- Print metadata inspection diagnostics before failing the production score workflow.

## 1.2.0 - 2026-10-07

- Align deployed website canonicals, navigation, and sitemap routes with Cloudflare directory URLs,
  and reject mismatches during the website build.
- Publish with a compatible npm client and GitHub OIDC trusted publishing, without an npm token.

- Contain decoded social-image audit paths within the build and detect multi-hop redirect loops.
- Give website routes distinct fingerprinted social cards and contextual JSON-LD; enforce built
  sitemap, robots, manifest, and image audits. Add current-section docs navigation and back-to-top.
- Bound remote-image downloads while reading, including chunked responses without Content-Length.
- Add opt-in content-versioned route manifest URLs and `getRouteManifestImage` for selecting
  generated metadata images, with deterministic invalidation from the full generation fingerprint.
- Document native Quality integration and add scheduled production metadata score checks.
- Keep the responsive mobile menu attached to its header.
- Refine all four neutral preset compositions with quieter details, bounded header labels,
  footer-safe long copy, complete layout scaling, and raster header-logo normalization.
- Refresh compatible dependencies and security patches; retain tested TypeScript and Satori
  versions where newer releases fail the supported toolchain or Node.js renderer.
- Refresh the documentation site with OG’s mint palette, shared typography and Lumen 4, including
  light and dark modes, inset ribbon navigation, optional reveals, and Astro page transitions.

Preset appearance changes deliberately regenerate cached cards (preset version 6). Existing
configuration and renderer contracts remain compatible. Inspect regenerated tracked assets before
publishing; custom renderers remain available for projects requiring an exact composition.

## 1.1.1 - 2026-08-25

- Normalize WebP, AVIF, and GIF card images to deterministic embedded PNG data so Sharp's SVG
  renderer preserves visible pixels for contain and cover presentation modes.

## 1.1.0 - 2026-08-25

- Add backward-compatible per-preset and per-card image presentation controls for contain/cover
  fitting, background surfaces, and deterministic padding.
- Keep cover cropping as the default while allowing transparent square, wide, and tall logos to
  render directly without consumer-side raster preprocessing.

## 1.0.0 - 2026-08-24

- Establish the documented package subpaths, runtime exports, configuration shapes, CLI commands,
  and machine-readable results as the stable public contract.
- Add a transparent 0–100 score to hosted, CLI, visual, and JSON inspection results while keeping
  the underlying pass, warning, and error evidence visible.
- Support the hosted checker during local Astro development while preserving production Turnstile
  verification requirements.

## 0.9.0 - 2026-08-24

- Harden the hosted checker with same-origin enforcement, server-validated single-use Cloudflare
  Turnstile tokens, stricter DNS response validation, and fail-closed deployment configuration.
- Test packed release candidates and published registry artifacts in plain Node.js, Astro, and
  Next.js consumers before completing a release.
- Upgrade every outdated runtime and development dependency to the latest stable version compatible
  with the supported Node.js and peer-dependency contract.
- Define and automate the final pre-1.0 release acceptance checklist while preserving the frozen
  public export surface.

## 0.8.0 - 2026-08-24

- Define the public compatibility and deprecation contract ahead of 1.0.
- Lock documented package subpaths and runtime exports with public API contract tests.
- Validate the complete package suite on Node.js 22 and 24.
- Add `santi-og inspect`, portable inspection APIs, localhost-capable reports, and a hosted checker
  for live metadata, redirects, structured data, and social image responses.
- Exercise pinned remote images in the documentation website build and the portable Next.js locale
  adapter in a real consumer.

## 0.7.0 - 2026-08-24

- Add portable hreflang alternates, locale-matrix helpers, and Next.js language alternate output.
- Add Fetch-compatible runtime image responses for prerendered or on-demand framework routes.
- Add pinned remote preset images with verified content-addressed caching and a typed SVG decoration
  slot for product-specific visuals.
- Add reusable audit config files, `llms.txt` and per-route Markdown auditing, and grouped audit
  summaries.
- Add Event, FAQPage, ImageObject, Offer, and WebPage Schema.org recipes.
- Upgrade nested npm, Yarn, and pnpm workspace manifests in addition to root manifests and pnpm
  catalogs.

## 0.6.0 - 2026-08-24

- Add an official Starlight metadata head adapter with deterministic route-to-image mapping.
- Add opt-in sitemap, robots, hreflang alternate, and redirect audit rules plus the
  `santi-og audit --standards` bundle.

## 0.5.0 - 2026-08-24

- Add `defineSite`, an official Astro metadata head component, deterministic route manifests, and
  built-site metadata/image auditing with human, JSON, and SARIF output.
- Add extensible JSON-LD recipes, arbitrary schema nodes, composition, extension helpers, and safe
  script serialization.
- Add nested content fields, local cover resolution, and declarative pagination and grouped archive
  cards.
- Emit canonical `twitter:url` metadata and expand common final-HTML audit coverage.

## 0.4.0 - 2026-08-22

- Add portable page metadata, card derivation, safe HTML rendering, and a dependency-free Next.js
  Metadata API adapter.
- Add a framework-neutral Markdown/MDX content entry point while preserving the Astro helpers as
  compatibility aliases.
- Add generic typed card collection mapping, multi-format output, generator and preset cache
  versioning, JSON summaries, migration reporting, and project upgrades.
- Bundle deterministic Inter typography and use glyph-aware wrapping in preset layouts.

## 0.3.0 - 2026-08-22

- Add neutral `simple`, `article`, `docs`, and `product` presets with configurable brand and theme.
- Add Markdown/MDX Astro content discovery and frontmatter-to-card mapping.
- Add deterministic `pathnameOutput` and `createPathCards` composition helpers.
- Make the CLI starter config use the preset API instead of shipping a custom SVG renderer.

## 0.2.1 - 2026-08-22

- Fix explicit `--config` file paths being treated as package directories.

## 0.2.0 - 2026-08-22

- Verify output-content digests and discover transitive worker sources.
- Add source globs and callbacks, output aliases, named output directories, and copied assets.
- Add encoded-renderer and legacy-card composition helpers plus a Satori worker helper.
- Add non-destructive image comparison, bounded automatic concurrency, and package config shorthand.

## 0.1.0

- Initial renderer-agnostic generator, CLI, content cache, tracked cleanup, Sharp renderer, Satori
  renderer, and worker-module support.
