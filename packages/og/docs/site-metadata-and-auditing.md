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
    robots: { index: true, follow: true },
  },
})

export const docs = site.page({
  pathname: '/docs',
  title: 'Documentation',
  description: 'Learn how the product works.',
  image: { output: 'docs.webp', alt: 'Example documentation card' },
})

export const card = site.card(docs, {
  data: page => ({ title: page.title, description: page.description, variant: 'docs' }),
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

## Localized alternates

Use one locale matrix for portable metadata and built-site expectations:

```ts
import { createAlternateLinksAuditRule } from '@santi020k/og/audit/rules'
import { createLocaleAlternates } from '@santi020k/og/locales'

const localeOptions = {
  defaultLanguage: 'es',
  locales: [
    { language: 'es', prefix: '' },
    { language: 'en', prefix: 'en' },
  ],
  siteUrl: 'https://example.com',
}

const page = site.page({
  alternates: createLocaleAlternates('/en/docs/', localeOptions),
  description: 'Localized documentation.',
  pathname: '/en/docs/',
  title: 'Documentation',
})

const rule = createAlternateLinksAuditRule({
  expectedAlternates: page => createLocaleAlternates(page.route, localeOptions),
  severity: 'error',
})
```

The metadata HTML renderer emits hreflang links, the Next.js adapter emits
`alternates.languages`, and the rule checks each language against its resolved URL. It detects
swapped destinations and a missing `x-default` even when two entries share a URL. Language matching
is case-insensitive. For URL-only checks, use `expectedHrefs` instead:

```ts
import { createLocaleAuditHrefs } from '@santi020k/og/locales'

const urlRule = createAlternateLinksAuditRule({
  expectedHrefs: createLocaleAuditHrefs(localeOptions),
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

Pass `noindexPolicy="minimal"` to keep only title, description, and robots on noindex pages. Use
`extra` for project-specific descriptors such as verification or theme metadata.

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
    publicPaths: { admin: '/admin/og' },
  },
  cards: createPathCards(pages),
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

## Extensible JSON-LD recipes

Built-in recipes cover websites, web pages, articles, software applications, events, FAQs, offers,
images, breadcrumbs, collections, people, and organizations. Compose them into a graph when nodes
share stable `@id` references:

```ts
import { articleSchema, composeJsonLd, organizationSchema, serializeJsonLd } from '@santi020k/og/schema'

const publisher = organizationSchema({
  id: 'https://example.com/#organization',
  name: 'Example',
  url: 'https://example.com',
})

const jsonLd = composeJsonLd(publisher, articleSchema({
  name: 'A useful guide',
  datePublished: '2026-08-24',
  publisher,
  url: 'https://example.com/guides/useful',
}))

const safeScriptContents = serializeJsonLd(jsonLd)
```

Recipes are deliberately open. Extend a known recipe with additional Schema.org properties, define
an arbitrary node, or create a reusable domain recipe:

```ts
import {
  defineSchema,
  defineSchemaRecipe,
  extendSchema,
  softwareApplicationSchema,
} from '@santi020k/og/schema'

const app = extendSchema(
  softwareApplicationSchema({ name: 'Example', url: 'https://example.com' }),
  { featureList: ['Fast', 'Accessible'], screenshot: 'https://example.com/app.png' },
)

const faqSchema = defineSchemaRecipe((questions: readonly { answer: string; question: string }[]) =>
  defineSchema({
    '@type': 'FAQPage',
    mainEntity: questions.map(item => defineSchema({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: defineSchema({ '@type': 'Answer', text: item.answer }),
    })),
  }),
)
```

The library does not reject properties it does not know. That keeps new Schema.org vocabulary and
specialized scenarios available without waiting for a library release.

## Declarative content archives

Content collections can generate detail cards plus pagination and grouped archives in one pass:

```ts
import { collectContentCards, groupArchive, paginateArchive } from '@santi020k/og/content'

cards: () => collectContentCards({
  directory: 'src/content/blog',
  coverFields: ['coverImage.ogImage', 'cover'],
  resolveCover: true,
  route: entry => `/blog/${entry.slug.split('/').at(-1)}/`,
  archives: [
    paginateArchive({
      pageSize: 10,
      basePath: '/blog/',
      data: page => ({ title: `Blog · Page ${page.pageNumber}` }),
    }),
    groupArchive({
      field: 'tags',
      basePath: '/blog/tags/',
      data: group => ({ title: `${group.group} posts` }),
    }),
  ],
})
```

Nested cover fields use dot notation. With `resolveCover`, relative cover values resolve beside the
content file and are tracked as card sources. The entry-level `route` mapper supports sites whose
content folders do not mirror their URLs. Archive callbacks customize data, outputs, and route
naming while the helper owns sorting and grouping.

## Audit the built site

The audit reads final HTML and images, so it catches template wiring and missing build artifacts
that source-only validators miss:

```bash
santi-og audit --site dist --site-url https://example.com
santi-og audit --site dist --site-url https://example.com --manifest public/og/manifest.json
santi-og audit --site dist --site-url https://example.com --json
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
    alternates: { requireXDefault: true },
  }),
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
    matchManifestMetadata: true,
  },
  failOnWarnings: true,
})
```

- **SEO and sharing.** Indexable pages need absolute public HTTP or HTTPS URLs. The canonical
  must use the production origin and match the built route. Both `og:url` and `twitter:url` must
  match it. For syndicated pages, set `launch.externalCanonicals` to a route-to-URL map such as
  `{ '/essay/': 'https://publisher.example/original/' }`. Use the sitemap rule's `excludeRoutes`
  when the original publisher owns the sitemap entry.
- **Crawler access.** Launch mode adds any missing sitemap, robots, hreflang and redirect rules.
  Existing configured rules of each kind keep their settings. Missing sitemap coverage and orphan
  sitemap routes default to errors. Coverage considers local entries in shared sitemaps. The
  robots rule checks wildcard user-agent groups against indexable paths and local image paths,
  including queries. It supports `*`, trailing `$`, longest matches and Allow on ties. It checks
  local sitemap destinations in robots.txt and sitemap indexes on disk. It does not simulate individual crawlers or fetch remote files.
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

For programmatic audits, `standardAuditRules()` enables sitemap, robots, hreflang alternate, and
redirect rules together. Each rule is independently configurable:

```ts
import { auditSite } from '@santi020k/og/audit'
import {
  createAlternateLinksAuditRule,
  createLlmsAuditRule,
  createRobotsAuditRule,
  createSitemapAuditRule,
} from '@santi020k/og/audit/rules'

const result = await auditSite({
  directory: 'dist',
  siteUrl: 'https://example.com',
  siteRules: [
    createSitemapAuditRule({ reportOrphans: true }),
    createRobotsAuditRule({
      requiredDirectives: [{ name: 'Allow', value: '/' }],
      expectedSitemaps: ['https://example.com/sitemap.xml'],
    }),
    createAlternateLinksAuditRule({ requireXDefault: true }),
    createLlmsAuditRule({ compatibilityFiles: ['llm.txt'] }),
  ],
})
```
