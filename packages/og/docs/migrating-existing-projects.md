# Migrating existing projects

## Upgrading from 1.x

Use the target CLI from the workspace root, even when only a nested app depends on OG.
After 2.0.0 is published, preview the dependency and catalog edits, review the JSON, then apply
the same plan and install.

```bash
pnpm dlx @santi020k/og@2.0.0 upgrade --root . --to 2.0.0 --dry-run --json
pnpm dlx @santi020k/og@2.0.0 upgrade --root . --to 2.0.0
pnpm install
```

The upgrade preserves pnpm workspace comments and existing release-age settings by default.
If the release is too new, wait for your normal install window. If your project approves an
exception, add `--allow-new-release` to both upgrade commands. This requires a pnpm workspace
and an exact version. It adds only `@santi020k/og@2.0.0` to `minimumReleaseAgeExclude` when
needed. `pnpm dlx` applies the same age limit before the CLI starts, so exclude that version for
the download too:

```bash
pnpm dlx --minimum-release-age-exclude=@santi020k/og@2.0.0 @santi020k/og@2.0.0 upgrade --root . --to 2.0.0 --allow-new-release --dry-run --json
pnpm dlx --minimum-release-age-exclude=@santi020k/og@2.0.0 @santi020k/og@2.0.0 upgrade --root . --to 2.0.0 --allow-new-release
```

The command leaves the lockfile to your package manager. An up-to-date project reports
an empty `changes` array.

In each app, use the existing build and generation scripts. Preserve any steps that produce input
HTML or content. For a conventional config, run these commands from the app directory.

```bash
pnpm exec santi-og compare --threshold 0
# Review differences before accepting the new images.
pnpm exec santi-og generate
pnpm exec santi-og check
```

A nonzero comparison result can mean that the new renderer changed the artwork. Inspect line
breaks, glyphs and image framing before regenerating. Presets now use the selected font's glyph
outlines for raster text. Provide a font covering any scripts or symbols missing from bundled Inter.

### Review the redesigned presets

Existing preset configs work without edits, but every card looks different:

- Titles and labels are larger, and copy is centered beside the artwork. The category label at the
  bottom right is gone. Set `badge`, or `preset.labels` for a whole variant, to change the one
  above the title.
- A brand without a logo shows its initial instead of a generic mark.
- Sizes other than 1.91:1 rearrange instead of stretching. Check fragments from
  `preset.decoration` at those sizes. Their coordinates are unchanged.
- An unknown `variant` stops generation. It used to render without artwork. Check variants that
  come from frontmatter or a CMS.

See the [preset guide](./preset-design.md) for the new presets, themes and layouts.

The generator and fingerprint changes rebuild cached outputs once. With
`routeManifest.cacheBust` enabled, image URLs change even when the pixels stay the same.
Rebuild your site with the refreshed manifest and commit tracked outputs and manifests together.
The manifest stays at version 1 and `check --json` keeps `stale` as an array of paths.

### Check custom Satori templates

This applies to configs that use `createSatoriRenderer` or `createSatoriWorkerRenderer`. Version 2
moves from Satori 0.36 to 0.65, which follows two browser layout rules that 0.36 ignored. Affected
cards still generate without an error, so look at the images:

- Padding and borders now add to `width` and `height`. An element with `width:100%` and padding
  overflows its parent, and content can run off the right or bottom edge. Set
  `box-sizing:border-box` on every element that combines a size with padding or a border. It isn't
  inherited.
- Elements with `position:absolute` now paint above siblings without a `position`, even when they come
  first. An absolute background can cover the copy. Set `position:relative` on the content that belongs
  above it.

```html
<div style="display:flex;position:relative;box-sizing:border-box;width:100%;height:100%;padding:72px">
  <img src="..." style="position:absolute;left:0;top:0;width:100%;height:100%" />
  <div style="display:flex;position:relative">Copy stays above the background</div>
</div>
```

Text spacing can also change slightly, so check titles for different line breaks.

### Check your release pipeline

- Run the [launch audit](./site-metadata-and-auditing.md#block-a-broken-launch) after the framework
  build. Standard audits now fail on zero HTML files. Verify `directory` and `exclude` if CI reports
  `no-html-pages`. Launch policies and failing on warnings are opt-in.
- Audit and inspection now parse HTML head elements and decode text and attribute values once.
  Remove extra HTML decoding in custom rules. Keep JSON-LD in the head or body. The Next.js adapter
  includes `other['twitter:url']`. Merge other custom fields without replacing that value.
- Merge card definitions that differ only in route spelling, trailing slash, query or fragment.
  Generation and manifest imports reject ambiguous routes and preserve the spelling of unique
  keys. Use complete version 1 manifests for audits. Each route needs a pathname and images with
  a matching output extension, format, primary flag and positive integer dimensions. Reserve
  separate paths for the cache, public manifest, assets, cards and their aliases.
- JavaScript page definitions must use a supported Open Graph type (`website`, `article` or
  `profile`). Use `socialTitle` and `socialDescription` for distinct sharing copy.
- Check local preset logo and cover paths relative to `config.root`. Missing files fail generation.
  A change in their bytes refreshes the affected cards and versioned URLs automatically.
- When moving outputs, enable `clean` during the move to remove the previously tracked files.
  Without cleanup, a reused key follows its new destination and the old file remains. Review
  legacy entries without recorded directories manually.
- Cleanup deletes the old files in the same run, so pages that still use their URLs lose the image.
  Publish the moved cards together with pages built from the new manifest. If old pages stay live
  for a while, or the pages build might fail in the same folder, move without `clean` and delete the
  old files yourself once nothing uses them. A later `clean` no longer tracks a reused key's old file.
- The route manifest follows `outputDirectory` unless you set `routeManifest.file`. Cleanup leaves the
  previous manifest in the old directory, so point its readers to the new file and delete the old one.

### Opt in to new output names or aggregate counts

The default filename encoding remains unchanged. If `/a/b` and `/a--b` share a filename, use
`pathnameOutput(pathname, { encoding: 'escaped' })`. The two routes then produce `a--b.webp`
and `a~2D~2Db.webp`. The root keeps `index.webp` and `/index` becomes `~index.webp`. Escaped
names decode valid percent escapes once per segment. A literal tilde becomes `~7E`.

Preview the full set before switching. Keep unambiguous old URLs as aliases. Use the manifest
URL for metadata, or set `image.output` once so page tags and card generation agree.

```js
const pathname = '/a--b'
const output = pathnameOutput(pathname, { encoding: 'escaped' })
const page = site.page({ pathname, title, description, image: { alt, output } })
```

`collectContentCards` passes every parsed entry to `aggregate` by default. Set
`aggregateScope: 'selected'` to count only entries that produced a card after filtering, draft
checks and mapping. Archive callbacks already receive that selection. Pass `encoding` to each
archive helper independently if you also want to rename archive cards.

## Prefer a preset for conventional cards

Use a preset when the old renderer mainly provided a branded background, logo, title, description,
badge, and optional image. Keep route lists, product copy, content discovery, assets, and colors in
the consumer:

```js
import { createPathCards } from '@santi020k/og'
import { definePresetConfig } from '@santi020k/og/presets'

const pages = [
  {
    pathname: '/',
    data: {
      badge: 'Home',
      description: 'Consumer-owned copy.',
      title: 'A reusable product card',
      variant: 'product',
    },
  },
]

export default definePresetConfig({
  cards: createPathCards(pages),
  outputDirectory: 'public/og/pages',
  preset: {
    brand: { name: 'Product', domain: 'example.com', logo: 'public/icon.png' },
    theme: { accent: '#7c3aed', background: '#0f172a' },
  },
})
```

`createPathCards` turns `/`, `/docs/api`, and encoded URL segments into stable WebP outputs. Set
`extension` or `directory` once instead of repeating output mapping for every page.

### Present covers and logos without preprocessing

Preset images use cover cropping by default. For transparent logos or product marks, set an image
surface, contain fitting, and an inset directly on the card. The renderer preserves the source
format and aspect ratio, including SVG, WebP, PNG, and pinned remote images:

```js
{
  image: 'public/project-logo.svg',
  imagePresentation: {
    background: '#f8fafc',
    fit: 'contain',
    padding: 64,
  },
  title: 'Project name',
  variant: 'product',
}
```

Set `preset.imagePresentation` to establish site-wide defaults. A card's
`imagePresentation` fields override those defaults without changing existing cover cards.

## Reuse page data for metadata

Replace separate page SEO objects and card definitions with one portable page definition. Map
renderer-only fields explicitly, then derive HTML descriptors or Next.js metadata from the same
title, description, URL, and image contract:

```js
import { createMetaTags, createPageCard, definePageMetadata } from '@santi020k/og/metadata'
import { toNextMetadata } from '@santi020k/og/metadata/next'

const page = definePageMetadata({
  pathname: '/docs',
  title: 'Documentation',
  description: 'Learn the product.',
  image: { output: 'docs.webp', alt: 'Documentation social card' },
})

const card = createPageCard(page, {
  data: ({ description, title }) => ({ description, title, variant: 'docs' }),
})

const site = { siteUrl: 'https://example.com', siteName: 'Example' }
const tags = createMetaTags(page, site)
const metadata = toNextMetadata(page, site)
```

For repeated site options, replace the individual calls with `defineSite`. Astro projects can render
the result with `@santi020k/og/astro/head`, and `routeManifest` lets the build audit verify that every
indexable route has the expected card and JSON-LD types.

Use `renderMetaTags` from `@santi020k/og/metadata/html` for escaped static or server-rendered HTML.
Run image generation before the web-framework build so every referenced static image exists.

## Framework-neutral Markdown and MDX

Replace custom recursive directory walking and YAML parsing with the content helper:

```js
import { collectContentCards } from '@santi020k/og/content'
import { definePresetConfig } from '@santi020k/og/presets'

export default definePresetConfig({
  cards: () => collectContentCards({
    directory: 'src/content/docs',
    map: entry => ({
      title: String(entry.frontmatter.title),
      description: String(entry.frontmatter.description ?? ''),
      badge: 'Docs',
      variant: 'docs',
    }),
  }),
  preset: { brand: { name: 'Documentation' }, variant: 'docs' },
})
```

The helper understands nested `index.md` routes, excludes drafts by default, and automatically
tracks each content file as a card source. Use `include` and `exclude` before parsing, `filter` and a
custom `draft` predicate after parsing, `coverFields` for fallbacks, and `aggregate` for tag,
pagination, or locale cards. Use `route` when the published URL differs from the content folder
structure. Existing `collectAstroContentCards` and `readAstroContent` imports from
`@santi020k/og/astro` remain compatibility aliases.

## Typed data catalogs and multiple formats

Use `createCards` for typed arrays, JSON, CMS results, pagination, or derived archives. It maps the
catalog once and can apply shared destinations, aliases, dimensions, and formats:

```ts
const cards = createCards(products, product => ({
  title: product.name,
  variant: 'product',
}), {
  output: product => `products/${product.slug}.webp`,
  formats: ['png', 'svg'],
  formatAliases: product => ({ png: [`share/${product.slug}.png`] }),
})
```

For Markdown collections, prefer `paginateArchive` and `groupArchive` over consumer-owned loops.
Nested cover fields and `resolveCover` replace local frontmatter traversal and asset resolution.

## Replace common SEO validators

Run the shared audit against final framework output, then keep a small project script only for
genuinely product-specific contracts such as native-icon byte parity or language alternates:

```bash
santi-og audit \
  --site apps/website/dist \
  --site-url https://example.com \
  --manifest apps/website/dist/og/manifest.json \
  --unique-images \
  --max-image-bytes 5000000
```

Use `schemaTypes` on page or route definitions to declare route-specific JSON-LD expectations.
The manifest carries those expectations into the audit without coupling the renderer core to a
particular Schema.org vocabulary.

## Keep a custom renderer when it is meaningful

Complex editorial art, bespoke data visualizations, and strict legacy pixel parity still justify a
consumer renderer. Use `createSharpRenderer`, `createSatoriRenderer`, or `createEncodedRenderer`
without duplicating orchestration. Large Satori collections can use `createSatoriWorkerRenderer`.

```js
import { defineConfig } from '@santi020k/og'
import { createSharpRenderer } from '@santi020k/og/sharp'

export default defineConfig({
  cards,
  renderer: createSharpRenderer({ renderSvg: createCardSvg }),
})
```

If a project publishes multiple names in the same format, use `aliases` to reuse the primary bytes.
Use `formats` and `formatAliases` when one logical card publishes SVG and raster variants. Use
`outputDirectories` for multi-app repositories and `assets` for pass-through files.

Keep unrelated media pipelines separate. A preset `og.config.mjs` can replace the old social-card
renderer while a launch-video or diagram script keeps its specialized renderer and dependencies.

## Migrated repository pattern

The migration uses presets for Lumen, commitprompt, Cult, PostLens, workspace-organizer,
santi020k-theme, Astro Doctor, eslint-config-basic, santi020k.com, and ContracTrack. Their route and
content definitions remain local, while their SVG escaping, text wrapping, Sharp setup, worker
wrappers, and repeated output mapping are removed.

Start with `santi-og migrate --report --json` to inventory the remaining work. Run
`santi-og compare --threshold 0.01` when visual parity is required; it renders in a temporary
directory and can fail CI when decoded pixel differences exceed the chosen ratio. Missing outputs
and dimension changes always fail because they have no comparable pixel ratio.
