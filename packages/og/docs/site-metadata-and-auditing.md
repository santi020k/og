# Site metadata, schemas, and auditing

The site APIs turn one page definition into framework metadata, a generated social card, a route
manifest, and build-time verification. They are optional: the rendering core remains independent of
web frameworks and Schema.org.

## Bind site defaults once

`defineSite` removes repeated site URLs, title templates, social-image paths, locales, and defaults:

```ts
import { defineSite } from '@santi020k/og/site'

export const site = defineSite({
  siteUrl: 'https://example.com',
  siteName: 'Example',
  publicImagePath: '/og',
  titleTemplate: '%s — Example',
  twitter: { site: '@example' },
  defaults: {
    image: { width: 1200, height: 630 },
    robots: { index: true, follow: true }
  }
})

export const docs = site.page({
  pathname: '/docs',
  title: 'Documentation',
  description: 'Learn how the product works.',
  image: { output: 'docs.webp', alt: 'Example documentation card' }
})

export const card = site.card(docs, {
  data: page => ({ title: page.title, description: page.description, variant: 'docs' })
})

export const tags = site.tags(docs)
export const html = site.html(docs)
export const nextMetadata = site.next(docs)
```

Use `socialTitle` for a complete sharing title without the document title template, or
`socialDescription` for a shorter summary. HTML and Next.js use each override for Open Graph
and X. Default card data follows these overrides. A custom `data` mapper receives the complete
page, so it can select either version. The manifest retains the original title and description.
When enabling exact matching, account for any title template in the final document.

## Icons and browser tags

Set the icons, manifest and browser colors once, next to the other site defaults:

```ts
export const site = defineSite({
  siteUrl: 'https://example.com',
  icons: true,
  manifest: true,
  themeColor: { light: '#ffffff', dark: '#0b1220' },
  colorScheme: 'light dark'
})
```

`icons: true` and `manifest: true` link the files written by the [`icons` config](../README.md#favicons-and-app-icons).
`themeColor` also accepts one color for both themes. Nothing is added for options you leave out.

| Option     | Other values                                                                          |
| ---------- | ------------------------------------------------------------------------------------- |
| `icons`    | `{ publicPath: '/docs/' }` when the files are in a subfolder or on a CDN              |
| `icons`    | `{ icon: [{ href, sizes, type }], apple: [{ href }] }` to link your own files instead |
| `manifest` | A URL, such as `'/app.webmanifest'`                                                   |

HTML and `MetadataHead` render these tags on every page, including noindex pages. Next.js reads icons
and the manifest from `metadata`, but reads colors from a separate export in the root layout:

```ts
import { toNextViewport } from '@santi020k/og/metadata/next'

export const viewport = toNextViewport(site.options) // or site.nextViewport()
```

Remove existing icon, manifest and `theme-color` tags from your layout when you turn these options on.

## Localized alternates

Use one locale matrix for portable metadata and built-site expectations:

```ts
import { createAlternateLinksAuditRule } from '@santi020k/og/audit/rules'
import { createLocaleAlternates } from '@santi020k/og/locales'

const localeOptions = {
  defaultLanguage: 'es',
  locales: [
    { language: 'es', prefix: '' },
    { language: 'en', prefix: 'en' }
  ],
  siteUrl: 'https://example.com'
}

const page = site.page({
  alternates: createLocaleAlternates('/en/docs/', localeOptions),
  description: 'Localized documentation.',
  pathname: '/en/docs/',
  title: 'Documentation'
})

const rule = createAlternateLinksAuditRule({
  expectedAlternates: page => createLocaleAlternates(page.route, localeOptions),
  severity: 'error'
})
```

The metadata HTML renderer emits hreflang links, the Next.js adapter emits
`alternates.languages`, and the rule checks each language against its resolved URL. It detects
swapped destinations and a missing `x-default` even when two entries share a URL. Language matching
is case-insensitive. For URL-only checks, use `expectedHrefs` instead:

```ts
import { createLocaleAuditHrefs } from '@santi020k/og/locales'

const urlRule = createAlternateLinksAuditRule({
  expectedHrefs: createLocaleAuditHrefs(localeOptions)
})
```

## Astro head integration

Astro projects can render the portable descriptors without maintaining a conditional meta-tag
component:

```astro
---
import MetadataHead from '@santi020k/og/astro/head'
import { page, site } from '../metadata'
---

<head>
  <MetadataHead page={page} site={site.options} />
</head>
```

Pass `noindexPolicy="minimal"` to keep only title, description, robots, icons, and browser tags on
noindex pages. Use `extra` for project-specific descriptors such as site verification.

### React, Vue and Vite

`@santi020k/og/react` exports a `MetadataHead` component for React 19, and `@santi020k/og/metadata/unhead`
exports `toUnhead` for `useHead()` in Vue and Nuxt. Both take the same `page`, `site`, `noindexPolicy`,
`extra` and `transform` options as the Astro component. The Vite plugin from `@santi020k/og/vite`
generates images, writes metadata into HTML entries and audits the build. See the
[package guide](../README.md#react-vue-and-other-frameworks) for examples.

### Starlight

Starlight component overrides can preserve the framework's descriptors while adding deterministic
social-image metadata:

```astro
---
import StarlightMetadataHead from '@santi020k/og/astro/starlight'
---

<StarlightMetadataHead {...Astro.props} />
```

The adapter maps `/guide/getting-started/` to `/og/guide--getting-started.webp`. Frontmatter can
override the defaults with `ogImage` and `ogImageAlt` when the content schema permits those fields.

## Route manifest

Enable `routeManifest` to publish a deterministic map from routes to every generated image and
alias:

```ts
export default definePresetConfig({
  routeManifest: {
    cacheBust: true,
    file: 'public/og/manifest.json',
    publicPath: '/og',
    publicPaths: { admin: '/admin/og' }
  },
  cards: createPathCards(pages)
  // renderer or preset...
})
```

`createPathCards` and `createPageCard` attach route information automatically. Typed catalogs can
provide it with the `route` callback in `createCards`. The manifest has no timestamp, participates
in `santi-og check`, and includes dimensions, formats, aliases, named output directories, and
public URLs. With `cacheBust: true`, each public URL receives a short `?v=` value derived from the
same complete fingerprint used by generation. Changes to card data, dimensions, config, renderer,
declared sources, or the generator version therefore give social crawlers a new URL instead of a
stale cached image.

Validate imported JSON once at module scope. The reader indexes the original route spellings
and keeps the index out of serialized JSON. Lookups ignore surrounding slashes, query strings and
fragments. A collision such as `/docs` and `/docs/` throws during creation or parsing.

```ts
import rawManifest from './public/og/manifest.json' with { type: 'json' }
import { getRouteManifestImage, getRouteManifestRoute, parseRouteManifest } from '@santi020k/og'

const manifest = parseRouteManifest(rawManifest)
const route = getRouteManifestRoute(manifest, '/docs')
const image = getRouteManifestImage(manifest, '/docs', { format: 'webp' })
if (!image?.url) throw new Error('Missing public WebP for /docs')
const socialImage = { alt: route?.alt ?? 'Documentation', url: image.url }
```

Pass the versioned URL to your metadata adapter. An image in a named directory needs a matching
`publicPaths` entry to receive a URL. The selector defaults to the first primary image. Use
`primary: false` for an alias. Treat an indexed manifest as read-only and parse again after edits.

## Generated JSON-LD

Set `jsonLd` in the site options to add a Schema.org graph to every head output: `renderMetaTags` through
`defineSite().html()`, the Astro and React `MetadataHead` components, `toUnhead` and the Vite plugin. It
is built from the same page definition as the tags, so titles, descriptions, canonical URLs, images and
dates can't drift apart:

```ts
import { defineSite } from '@santi020k/og/site'
import { faqSchema } from '@santi020k/og/schema'

export const site = defineSite({
  jsonLd: { publisher: { logo: '/icon-512.png', name: 'Example', sameAs: ['https://github.com/example'] } },
  siteName: 'Example',
  siteUrl: 'https://example.com'
})

export const guide = site.page({
  article: { authors: ['Ada Lovelace'], publishedTime: '2026-08-24' },
  description: 'How to set up structured data.',
  jsonLd: {
    articleType: 'TechArticle',
    breadcrumbs: [{ href: '/', name: 'Home' }, { href: '/guides/', name: 'Guides' }, { name: 'Structured data' }],
    nodes: [faqSchema([{ answer: 'Yes.', question: 'Is it generated?' }])]
  },
  pathname: '/guides/structured-data/',
  title: 'Structured data'
})
```

| Node                                              | When                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------- |
| `WebSite`                                         | Every page. Named after `siteName`.                                           |
| `Organization` or `Person`                        | When `jsonLd.publisher` is set.                                               |
| `WebPage`, or `ProfilePage` for `type: 'profile'` | Every page, with its image and article dates.                                 |
| `Article`, or the page's `jsonLd.articleType`     | Article pages, with authors, dates, section and tags.                         |
| `BreadcrumbList`                                  | When the page lists `jsonLd.breadcrumbs`. The last item defaults to the page. |
| Anything else                                     | `jsonLd.nodes`, such as the recipes below.                                    |

Nodes link to each other with stable `@id` values based on the canonical URL. A page can enable JSON-LD
with its own `jsonLd` options even when the site doesn't, and `jsonLd: false` leaves it out of that page.
With `noindexPolicy: 'minimal'`, noindex pages get none. Call `createJsonLd(page, site)` from
`@santi020k/og/metadata/json-ld` to get the graph yourself, for example for a Next.js page through
`<JsonLd page={page} site={site} />` from `@santi020k/og/react`.

The site option is off by default, so projects that already write JSON-LD don't get a second copy.

## Extensible JSON-LD recipes

Built-in recipes cover websites, web pages, articles, software applications, events, FAQs, offers,
images, breadcrumbs, collections, people, and organizations. Compose them into a graph when nodes
share stable `@id` references:

```ts
import { articleSchema, composeJsonLd, organizationSchema, serializeJsonLd } from '@santi020k/og/schema'

const publisher = organizationSchema({
  id: 'https://example.com/#organization',
  name: 'Example',
  url: 'https://example.com'
})

const jsonLd = composeJsonLd(
  publisher,
  articleSchema({
    name: 'A useful guide',
    datePublished: '2026-08-24',
    publisher,
    url: 'https://example.com/guides/useful'
  })
)

const safeScriptContents = serializeJsonLd(jsonLd)
```

Recipes are deliberately open. Extend a known recipe with additional Schema.org properties, define
an arbitrary node, or create a reusable domain recipe:

```ts
import { defineSchema, defineSchemaRecipe, extendSchema, softwareApplicationSchema } from '@santi020k/og/schema'

const app = extendSchema(softwareApplicationSchema({ name: 'Example', url: 'https://example.com' }), {
  featureList: ['Fast', 'Accessible'],
  screenshot: 'https://example.com/app.png'
})

const faqSchema = defineSchemaRecipe((questions: readonly { answer: string; question: string }[]) =>
  defineSchema({
    '@type': 'FAQPage',
    mainEntity: questions.map(item =>
      defineSchema({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: defineSchema({ '@type': 'Answer', text: item.answer })
      })
    )
  })
)
```

The library does not reject properties it does not know. That keeps new Schema.org vocabulary and
specialized scenarios available without waiting for a library release.

## Declarative content archives

Content collections can generate detail cards plus pagination and grouped archives in one pass:

```ts
import { collectContentCards, groupArchive, paginateArchive } from '@santi020k/og/content'

cards: () =>
  collectContentCards({
    directory: 'src/content/blog',
    coverFields: ['coverImage.ogImage', 'cover'],
    resolveCover: true,
    route: entry => `/blog/${entry.slug.split('/').at(-1)}/`,
    archives: [
      paginateArchive({
        pageSize: 10,
        basePath: '/blog/',
        data: page => ({ title: `Blog · Page ${page.pageNumber}` })
      }),
      groupArchive({
        field: 'tags',
        basePath: '/blog/tags/',
        data: group => ({ title: `${group.group} posts` })
      })
    ]
  })
```

Nested cover fields use dot notation. Covers that start with `./` or `../` resolve beside the content
file, and covers that start with `/` resolve in `publicDirectory`, which defaults to `public`. With
`resolveCover`, every local cover resolves that way and the card gets the absolute path. A cover that
names no file is left out with a warning, and local covers are tracked as card sources. The entry-level `route` mapper supports sites whose
content folders do not mirror their URLs. Archive callbacks customize data, outputs, and route
naming while the helper owns sorting and grouping.

## Audit the built site

The audit reads final HTML and images, so it catches template wiring and missing build artifacts
that source-only validators miss:

```bash
santi-og audit --site dist --site-url https://example.com
santi-og audit --site dist --site-url https://example.com --manifest public/og/manifest.json
santi-og audit --site dist --site-url https://example.com --json
santi-og audit --site dist --site-url https://example.com --json --compact
santi-og audit --site dist --site-url https://example.com --sarif > results.sarif
santi-og audit --site dist --site-url https://example.com --standards
santi-og audit --site dist --site-url https://example.com --llms
```

To share the same policy between local development and CI, create `og.audit.config.mjs`:

```js
import { standardAuditRules } from '@santi020k/og/audit/rules'
import { defineAuditConfig } from '@santi020k/og/audit/config'

export default defineAuditConfig({
  directory: 'dist',
  manifest: 'public/og/manifest.json',
  siteUrl: 'https://example.com',
  ...standardAuditRules({
    sitemap: { reportOrphans: true },
    alternates: { requireXDefault: true }
  })
})
```

Run `santi-og audit` with no repeated path or policy flags. CLI flags override scalar config values;
`--standards` and `--llms` append their rules to configured `siteRules`. Human output also groups
repeated issue codes into a compact root-cause summary after the detailed findings.

It checks titles, descriptions, robots, canonicals, Open Graph, X metadata, canonical-route
consistency, local image existence and dimensions, duplicate titles, optional duplicate images,
manifest coverage, and orphaned route cards. `auditSite` also accepts project-specific asynchronous
rules for product requirements that do not belong in the core library.

Set `siteUrl` so the audit knows which absolute image URLs belong to the site. Without it, only
relative images and those on the same origin as the page's canonical are checked on disk. A
syndicated page whose canonical points to another publisher needs `siteUrl` for that check.

Set `allowNoindexCards: true` in the audit config when a built `noindex` page intentionally
has a card. The audit still checks its OG image against the manifest and verifies local files.
Unlisted `noindex` pages need no card. Redirects and absent routes still produce orphan warnings.
Only indexable pages count for sitemap coverage, duplicate checks and required launch routes.

### Block a broken launch

Run `santi-og check` to catch stale generated files. Run `santi-og audit --launch` on the
**final build directory** before publishing it. A framework can drop a tag or omit an image
even when generation was successful.

```bash
pnpm exec santi-og audit --site dist --site-url https://example.com --launch --json
```

Supply the production origin via `siteUrl` or `--site-url`. A launch audit is offline. It checks
local images on disk, including a separate X image, and validates the URL syntax of external
images. Use `santi-og inspect https://example.com` to test the deployed page and primary image.

An audit with no HTML files always fails. Launch mode also fails if no page can be indexed. List
critical routes to catch a partial build or an accidental `noindex` on one page. For example,
a documentation site could use this `og.audit.config.mjs` and run `santi-og audit` in CI.

```js
import { defineAuditConfig } from '@santi020k/og/audit/config'

export default defineAuditConfig({
  directory: 'dist',
  siteUrl: 'https://example.com',
  manifest: 'dist/og/manifest.json',
  maxImageBytes: 1_000_000,
  launch: {
    requiredRoutes: ['/', '/docs/'],
    maxTitleLength: 65,
    maxDescriptionLength: 160,
    requireUniqueDescriptions: true,
    matchManifestMetadata: true
  },
  failOnWarnings: true
})
```

- **SEO and sharing.** Indexable pages need absolute public HTTP or HTTPS URLs. The canonical
  must use the production origin and match the built route. Both `og:url` and `twitter:url` must
  match it. For syndicated pages, set `launch.externalCanonicals` to a route-to-URL map such as
  `{ '/essay/': 'https://publisher.example/original/' }`. Use the sitemap rule's `excludeRoutes`
  when the original publisher owns the sitemap entry.
- **Crawler access.** Launch mode adds any missing sitemap, robots, hreflang, redirect and browser metadata rules.
  Existing configured rules of each kind keep their settings. Missing sitemap coverage and orphan
  sitemap routes default to errors. Coverage considers local entries in shared sitemaps. The
  robots rule checks wildcard user-agent groups against indexable paths and local image paths,
  including queries. It supports `*`, trailing `$`, longest matches and Allow on ties. It checks
  local sitemap destinations in robots.txt and sitemap indexes on disk. It does not simulate individual crawlers or fetch remote files.
- **Icons and browser tags.** Broken icon and manifest links are errors. Missing `charset`,
  `viewport`, `theme-color`, favicon and Apple touch icon tags are warnings.
  [Configure the browser metadata rule](#check-icons-and-browser-tags) to change what a site needs.
- **Metadata quality.** Empty values, conflicting single-value tags, bad card types, invalid
  image dimensions, malformed JSON-LD and Googlebot indexing blocks produce errors. Repeated
  identical social tags, repeated descriptions, long titles and long descriptions produce
  warnings. Length targets default to 60 and 160 characters. Set project-specific budgets or
  turn off repeated description warnings with `requireUniqueDescriptions: false`.
- **Manifest copy.** Enable `matchManifestMetadata` only when the final title and description
  should match the corresponding fields supplied by the card. This option requires a manifest.
  It compares the document title and description, not Open Graph or X copy, so it also works with
  `socialTitle` and `socialDescription`. Leave it off only when the final document copy intentionally differs from
  the manifest, for example because a title template adds text that the card does not have.
- **CI behavior.** Errors fail the command. `failOnWarnings: true` or `--fail-on-warnings` also
  returns exit code 1 and sets `passed` to false for warnings. JSON and SARIF retain the original
  severity. `santi-og inspect` accepts the same warning flag. Use `--launch` with an existing
  config to try the checks without losing custom rules or launch options.

### Recommended metadata

Launch audits and `santi-og inspect` also warn about tags that are present but could be better:

| Code                                                                  | Problem                                                                                                    |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `missing-og-site-name`                                                | No `og:site_name`, so shares don't show the site name                                                      |
| `invalid-og-type`                                                     | `og:type` is not an Open Graph type, such as `website`, `article` or `profile`                             |
| `invalid-og-locale`, `og-locale-mismatch`                             | `og:locale` is not written like `en_US`, or its language differs from `<html lang>`                        |
| `invalid-article-published-time`, `invalid-article-modified-time`     | An article date is not an ISO 8601 date that exists. Dates without an offset count as UTC                  |
| `missing-article-published-time`, `article-modified-before-published` | An article has no publication date, or was modified before it was published                                |
| `description-repeats-title`                                           | The description is the same as the title                                                                   |
| `insecure-og-image`                                                   | An HTTPS page uses an HTTP `og:image`                                                                      |
| `small-og-image`, `og-image-aspect-ratio`                             | A large card image is smaller than 1200×630 or far from 1.91:1, or a summary image is smaller than 144×144 |
| `incomplete-json-ld`                                                  | JSON-LD has no `https://schema.org` context, or an item has no `@type`                                     |

Pages made with `defineSite` and a `siteName` pass all of these. Without `failOnWarnings`, they do not fail
the audit.

### Check icons and browser tags

`--launch`, `--standards` and `standardAuditRules()` check the tags that browsers use outside the
page content on every indexable page:

| Check                                                                       | Result         |
| --------------------------------------------------------------------------- | -------------- |
| Icon, Apple touch icon or manifest link has no built file                   | Error          |
| Icon is unreadable, or the manifest is not a JSON object                    | Error          |
| Manifest icon has no `src` or no built file                                 | Error          |
| Declared `sizes` differ from the PNG, ICO or other raster file              | Warning        |
| Missing `charset`, `viewport`, `theme-color`, favicon or `apple-touch-icon` | Warning        |
| `theme-color` or a manifest color is not a CSS color                        | Warning        |
| Missing manifest link                                                       | Off by default |
| Manifest lacks something needed to install the site                         | Off by default |

A `favicon.ico` at the root of the build counts as a favicon without a link. Data URLs and icons on
another origin are not checked. Set `siteUrl` so the audit recognizes the site's own absolute URLs.

```js
standardAuditRules({
  browser: {
    requireThemeColor: false, // also requireFavicon and requireAppleIcon
    requireManifest: true,
    requireInstallable: true, // name, start URL, display mode, 192px and 512px icons
    severity: 'error' // for missing tags, invalid colors and wrong sizes
  }
})
```

Launch mode adds every standard rule that is not configured, so `browser: false` only skips the rule
in other audits. For a launch audit, turn off the requirements you don't need instead.

CSS variables do not work in `theme-color`, so the audit reports values such as `var(--brand)`.

`santi-og inspect` reports the same tags on a live page. It also downloads the manifest and up to 10
icons. A missing file, or an HTML page in place of an icon, is an error. A page without an icon link passes when the
site serves `/favicon.ico`. Programmatic results expose the tags as `metadata.browser`.

### Compare builds in pull requests

An audit catches a broken page, not a change nobody meant to make. `santi-og diff <base> <head>` compares
two builds route by route and reports what changed:

| Severity | Changes                                                                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Error    | An indexable page removed or made noindex; a title, description, canonical URL, `og:title`, `og:description` or `og:image` removed; a social image file missing for the same URL.       |
| Warning  | A changed canonical URL; a removed `og:image:alt`, `twitter:image`, `twitter:card`, `og:type`, JSON-LD type or hreflang alternate; a page that starts redirecting or becomes indexable. |
| Other    | Everything else: edited copy, new pages, new types, and social images whose pixels changed.                                                                                             |

Problems on pages that stay noindex are reported as other changes. The command exits with an error when
it finds errors, or warnings with `--fail-on-warnings`. `--markdown` prints a comment for the pull request
and `--json` the full result. `--exclude` leaves out HTML files by glob, such as `--exclude '404.html'`.
`diffBuilds()` and `buildDiffToMarkdown()` from `@santi020k/og/audit` do the same from code.

This workflow builds the base branch next to the pull request, writes the comparison to the job summary,
and keeps one comment on the pull request up to date. Change `pnpm build` and `dist` to match the project:

```yaml
name: Metadata diff

on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v6
        with:
          node-version: 22
          cache: pnpm
      - name: Build the base branch
        env:
          BASE_REF: ${{ github.base_ref }}
        run: |
          git worktree add ../base "origin/$BASE_REF"
          cd ../base && pnpm install --frozen-lockfile && pnpm build
      - name: Build this pull request
        run: pnpm install --frozen-lockfile && pnpm build
      - name: Compare metadata
        env:
          GH_TOKEN: ${{ github.token }}
          PR: ${{ github.event.pull_request.number }}
        run: |
          status=0
          pnpm exec santi-og diff ../base/dist dist --markdown > metadata-diff.md || status=$?
          cat metadata-diff.md >> "$GITHUB_STEP_SUMMARY"
          gh pr comment "$PR" --edit-last --create-if-none --body-file metadata-diff.md
          exit $status
```

`--edit-last` edits the newest comment from the same account, so give the workflow its own token if other
steps comment too. Pull requests from forks get a read-only token and can't comment; the job summary
still shows the comparison.

### Run rules from code

For programmatic audits, `standardAuditRules()` enables sitemap, robots, hreflang alternate,
redirect, and browser metadata rules together. Each rule is independently configurable:

```ts
import { auditSite } from '@santi020k/og/audit'
import {
  createAlternateLinksAuditRule,
  createLlmsAuditRule,
  createRobotsAuditRule,
  createSitemapAuditRule
} from '@santi020k/og/audit/rules'

const result = await auditSite({
  directory: 'dist',
  siteUrl: 'https://example.com',
  siteRules: [
    createSitemapAuditRule({ reportOrphans: true }),
    createRobotsAuditRule({
      requiredDirectives: [{ name: 'Allow', value: '/' }],
      expectedSitemaps: ['https://example.com/sitemap.xml']
    }),
    createAlternateLinksAuditRule({ requireXDefault: true }),
    createLlmsAuditRule({ compatibilityFiles: ['llm.txt'] })
  ]
})
```
