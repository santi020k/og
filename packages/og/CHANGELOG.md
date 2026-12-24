# Changelog

## 2.1.0

### Minor Changes

- `santi-og audit --json --compact` and `santi-og inspect --json --compact` print a one-line report that keeps every finding and the totals but leaves out the metadata of each page and the checks that passed. The audit report replaces `pages` with `pageCount`. Quality's `santi-og-json` parser reads both forms, and the audit of a 1,063-page site shrinks from 1.7 MB to 25 KB.

### Patch Changes

- Satori 0.67.1 renders the cards. Its new legacy compatibility flags are opt-in, so cards look the same, but each card's cache key changes and the cards regenerate once.

  The worker pool now reports a renderer crash to active and queued jobs even when the renderer throws a string.

## 2.0.1 - 2026-12-17

- `santi-og inspect` reads the size of every WebP social image. It decoded the start of the file as
  UTF-8 text, so when the bytes of the RIFF size also formed a UTF-8 character, such as `dc bb` in
  a 48 KB image, it missed the WebP signature and warned that the image dimensions could not be
  determined. Signatures are now compared byte by byte.
- Cards regenerate once, because the generator version is part of their cache key.

## 2.0.0 - 2026-12-17

### Upgrade notes

- Rebuild cached cards once and refresh versioned image URLs. See the
  [upgrade guide](docs/migrating-existing-projects.md#upgrading-from-1x).
- Every preset card looks different, and cards regenerate once with preset version 8. An unknown
  `variant` now stops generation.
- Satori now adds padding to element sizes and paints absolutely positioned elements above static content.
  [Check custom Satori templates](docs/migrating-existing-projects.md#check-custom-satori-templates)
  before upgrading.
- Metadata tags can carry `media`, `sizes` and `type`. Code that renders tags itself must pass them
  through. See [Check code that renders head tags itself](docs/migrating-existing-projects.md#check-code-that-renders-head-tags-itself).
  `@santi020k/og/astro/head` now writes tags in the same order as the other outputs.
- Inspection downloads linked icons and the manifest, and launch audits and inspection check more
  metadata, so existing sites can score lower than before. The new metadata checks are warnings.
- Deprecate `collectAstroContentCards` and `readAstroContent` from `@santi020k/og/astro`. Import
  `collectContentCards` and `readContent` from `@santi020k/og/content`. The aliases are removed in 3.0.
- A content `directory` that does not exist now stops generation instead of producing no cards, which with
  `clean` removed every content card. A local content cover outside `root` also stops generation.
- Mark the Vite plugin, the React component, the Unhead adapter and `santi-og diff` as experimental in
  `STABILITY.md`, and add a migration guide section on adopting the new 2.0 features.

### Cards and presets

- Redesign the `simple`, `article`, `docs` and `product` presets with larger type, balanced titles
  and new artwork.
- Add `cover`, `code`, `stats`, `quote`, `profile` and `event` presets, and optional `author`,
  `meta`, `code`, `stats` and `event` card data.
- Add `release`, `screenshot`, `compare`, `chart`, `bento` and `poster` presets, with `release`,
  `address`, `compare` and `chart` card data, and a `beams` background pattern.
- Add seven named themes, per-card `theme`, background `pattern` and translated `labels`.
- Add project layouts with `preset.layouts` and measured text tools. Export `presetThemes` and
  `presetVariants`.
- Reflow presets for square, portrait and banner sizes instead of stretching them. Square and story
  cards center their artwork above the copy, and story cards use larger titles and copy.
- Add `typography.fallbacks` and `typography.code.fallbacks` for characters the preset typeface lacks.
  Each character uses the first fallback that draws it.
- Warn when a card has characters no font draws, or more items than its layout shows, such as a fifth
  stat. Add `onWarning` and the `PresetWarning` types. By default, warnings print as Node.js process
  warnings.
- Shrink long stat values, release versions and comparison figures to fit before shortening them.
  Shortened text no longer leaves a space or punctuation before the ellipsis.
- Add `santi-og init --preset` and `--theme`.
- Reject unknown preset variants with the list of valid names. Stop treating line breaks and
  repeated spaces in copy as truncated text.
- Shape preset raster text with the selected font and weight. SVG output keeps selectable text.
- Render up to four preset cards at a time by default and reuse repeated text measurements. Output is
  unchanged. Set `concurrency: 1` if custom layouts or decorations share state between cards.
- Accept valid AVIF images when downloading and reusing pinned preset assets. Reject mislabeled bytes.
- Download a pinned remote image once when several cards request it together.
- Add an experimental `@santi020k/og/takumi` renderer for HTML, JSX-shaped and node templates. It needs
  the optional `@takumi-rs/core` and `@takumi-rs/helpers` packages.
- Parse strings passed to `html()` in one step. Large embedded images no longer take seconds or minutes.

### Icons and browser metadata

- Generate `favicon.ico`, `favicon.svg`, an Apple touch icon, app icons and `site.webmanifest` from one
  SVG with the `icons` config. Generation refuses to replace icons it did not create, but replaces its own
  after an image optimizer strips their marker. `icons.background` must be an opaque hex, `rgb()`, `hsl()`
  or `hwb()` color, or a color name.
- Add `icons`, `manifest`, `themeColor` and `colorScheme` to the site options for HTML, Astro and Next.js.
  Next.js layouts read the colors from `toNextViewport` or `site.nextViewport()`.
- Check favicons, Apple touch icons, web app manifests, `theme-color`, `viewport` and `charset` with
  `createBrowserMetadataAuditRule`. The rule is part of `--launch`, `--standards` and
  `standardAuditRules()`. Inspection reports the same tags and exposes them as `metadata.browser`.
- Warn about invalid `theme-color` and manifest colors. Add `requireInstallable` to check what a manifest
  needs before browsers offer to install the site. Inspection and the audit check manifests the same way,
  and accept manifests saved with a byte-order mark.

### Page metadata and frameworks

- Generate JSON-LD from the page definition. Set `jsonLd` in the site options and every head output adds a
  graph with the website, publisher, page, article and breadcrumbs, built from the `@santi020k/og/schema`
  recipes. Pages add extra nodes or opt out. `createJsonLd` lives in `@santi020k/og/metadata/json-ld`, and
  React gets a `JsonLd` component.
- Add `@santi020k/og/vite`, a Vite plugin for React, Vue, Svelte, Solid and other Vite apps. It generates
  images, writes page metadata into HTML entries such as `index.html`, and audits each build. An entry
  such as `contact.html` is the route `/contact.html`, as the audit reads it, and the page's tags replace
  the template's own title, description, icons and other tags the page defines.
- Add the `@santi020k/og/astro/integration` Astro integration. It generates images before `astro dev` and
  `astro build`, then audits the build and fails it on errors. Its `audit` options, like the Vite
  plugin's, match the audit config: `maxImageBytes` is a number and `requireUniqueImages` a boolean.
- Add `MetadataHead` for React 19 from `@santi020k/og/react`, and `toUnhead` for Vue, Nuxt and other Unhead
  projects from `@santi020k/og/metadata/unhead`. React is an optional peer dependency.
- Export `selectHeadTags` from `@santi020k/og/metadata`, which every head output uses to apply
  `noindexPolicy`, `transform` and `extra`.
- The metadata, site and HTML helpers no longer import Node.js modules, so browser bundles can use them.
- Separate social copy from document metadata with `socialTitle` and `socialDescription`. Validate
  the Open Graph type in JavaScript. Support `allowNoindexCards` and language-aware `expectedAlternates`.
- Emit `twitter:url` through the Next.js adapter.

### Audits, inspection and diffs

- Add `audit --launch` for indexable routes, crawl access, production URLs, metadata conflicts,
  snippets and local OG and X images. Add `--fail-on-warnings` to audit and inspect.
- Check metadata beyond the required tags: `og:site_name`, `og:type` values, the `og:locale` format and
  page language, article dates, a description that repeats the title, HTTP images on HTTPS pages, card
  image size and proportions, and JSON-LD without a Schema.org `@context` or `@type`. Article dates must
  exist, and dates without an offset count as UTC, so every machine reads them the same way.
- Inspect a whole deployed site with `santi-og inspect <url> --sitemap`, or `inspectSite()`, which the
  package root now exports too. It reads the sitemap from robots.txt, inspects up to 50 pages, and reports
  titles, descriptions and canonicals that pages share. Pages on the host a site redirects to, such as
  `www`, count as the site's own.
- Name the command in the `--json` output of `audit`, `inspect`, `migrate` and `upgrade` with a `command`
  field, as `check` already does. `inspect --json` adds `scope: "page"` or `scope: "site"`, because the
  two reports have different shapes. Quality's `santi-og-json` parser reads them.
- Add `santi-og diff <base> <head>` and `diffBuilds()` to compare the metadata of two builds in a pull request.
  It fails on pages that are removed or become noindex, on lost social tags and on social images that cannot be
  read, reports changed social images by pixels, and prints Markdown for a pull request comment. A default
  image that many pages share is compared once.
- Read sitemap URLs written as CDATA, and decode each entity once, in audits and inspection alike.
- Download linked icons and the manifest during inspection. Missing files and HTML fallback pages are errors.
- Parse final HTML consistently, decode entities once and reject empty builds. Test the launch checks on
  exported Astro and Next.js sites.
- Match percent-encoded URLs to built folders with non-ASCII names in audits. Read robots directives
  from the body and crawler names in `X-Robots-Tag`.

### Content collections

- Resolve content covers that start with `./` or `../` beside the content file, and covers that start with
  `/` in the public folder, so the Astro blog template's `heroImage` and public URLs work without
  `resolveCover`. Set `publicDirectory` (default `public`) for another static folder. Covers that already
  name a file from `root` keep their value and cache key.
- Leave out a content cover that names no file, with a warning, instead of stopping generation. Add
  `onWarning` and the `ContentWarning` types. By default, warnings print as Node.js process warnings
  (`OG_CONTENT_MISSING_COVER`).
- With `resolveCover`, resolve covers that start with `/` in the public folder instead of as absolute file
  paths. `resolveContentAsset` takes an optional `{ root, publicDirectory }`.
- Accept a byte-order mark and trailing spaces or tabs on frontmatter `---` lines. Invalid frontmatter
  errors name the file. Read content files 16 at a time.
- Merge `groupArchive` groups that share a slug, such as `JavaScript` and `javascript`, and count each
  entry once.

### Generation, caching and the CLI

- Fail generation when a worker renderer exits, even with code 0, instead of waiting forever. Card data
  that cannot be cloned into a worker, such as a function or a `URL`, fails only that card with a clear
  message. A worker module without the expected export now names the module and the exports it has.
- Rebuild cards when a local module or literal file loaded by the config changes, or a preset option does.
  `check` used to report them as current. Add `configFile` for scripts that call `generate()`. A dev server
  that restarts in the same process loads an edited config again, and asks for a restart when a module the
  config imports has changed.
- Track effective local preset logos and covers, support literal `renderer.sourceFiles`, and
  keep cleanup tied to recorded output locations when directories move.
- Keep previous cards until their replacements are written. Cleanup leaves files that another tool has
  replaced or that the project now uses as inputs.
- Validate imported version 1 manifests with `parseRouteManifest` and index full routes and images
  for `getRouteManifestRoute` and `getRouteManifestImage`. Reject ambiguous routes and output
  collisions with either manifest before writing.
- Share file digests within a generation. Configure `cache.sourceRoot` for workspace inputs.
- Add optional `encoding: 'escaped'` filenames and `aggregateScope: 'selected'` for content counts.
- Skip directories when tracing worker sources, so renderers can use a directory as a base URL.
- Preview upgrades with `--dry-run`. Preserve pnpm workspace comments and install policy by default.
  Use `--allow-new-release` for an explicit exception scoped to one version.
- Preserve shared YAML anchors and support aliased catalogs when upgrading pnpm workspaces.
- Make repeated `santi-og upgrade` runs succeed without rewriting current manifests or catalogs.
- Leave `workspace:`, `link:`, `file:`, `portal:`, `patch:`, `npm:` alias, Git, URL and path specs alone
  when upgrading. A project that only links the package has nothing to upgrade instead of failing.
- Read pnpm catalog versions written as plain numbers, and keep each package.json's indentation, line
  endings and final newline when upgrading.

### Satori renderer

- Draw raster text with the configured fonts when `embedFont: false` is set. SVG output keeps live text.
  Before, PNG, WebP, JPEG and AVIF used fonts installed on the build machine.
- Apply `sharp.png` options to PNG output, as the Takumi renderer does.

### Dependencies

- Update Satori to 0.66, Fontkit to 3.1, Sharp to 0.35.6 and Inter to 5.3.2. The Satori adapter now
  uses native ESM and skips system font discovery when rasterizing outlined artwork.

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
