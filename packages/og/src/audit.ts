import { glob, readFile } from 'node:fs/promises'
import path from 'node:path'

import { createImageAuditor, localBase } from './audit-images.js'
import { htmlFileRoute, normalizeRoute } from './audit-routes.js'
import { withStandardRules } from './audit-standards.js'
import { type BrowserMetadata, browserMetadata } from './browser-metadata.js'
import { blocksIndexing, canonicals, meta, type ParsedHtml, parseHtml, refreshRedirect, robotsContent } from './html.js'
import { characterCount, metadataProblems, metadataUrl } from './metadata-checks.js'
import { assertPublicInspectionUrl } from './public-url.js'
import { getRouteManifestRoute, normalizePathname, type OgRouteManifest, parseRouteManifest } from './route-manifest.js'

export type AuditSeverity = 'error' | 'warning'

export interface AuditIssue {
  code: string
  file: string
  message: string
  route: string
  severity: AuditSeverity
}

export interface AuditedPage {
  alternates: readonly AuditedAlternateLink[]
  /** Icons, manifest and other browser head tags. Always set by auditSite. */
  browser?: BrowserMetadata
  canonical?: string
  description?: string
  file: string
  image?: string
  indexable: boolean
  redirect?: string
  route: string
  schemaTypes: readonly string[]
  title?: string
  twitterImage?: string
}

export interface AuditedAlternateLink {
  href: string
  language: string
}

export interface AuditRuleContext {
  directory: string
  page: AuditedPage
  siteUrl?: URL
}

export type AuditRule = (context: AuditRuleContext) => readonly AuditIssue[] | Promise<readonly AuditIssue[]>

export interface AuditSiteRuleContext {
  directory: string
  launch?: boolean
  pages: readonly AuditedPage[]
  siteUrl?: URL
}

export type AuditSiteRule = (context: AuditSiteRuleContext) => readonly AuditIssue[] | Promise<readonly AuditIssue[]>

export interface LaunchAuditOptions {
  /** Exact canonical destinations for syndicated pages, keyed by the built route. */
  externalCanonicals?: Readonly<Record<string, string>>
  /** Warn when a description exceeds this many characters. Defaults to 160. */
  maxDescriptionLength?: number
  /** Warn when a title exceeds this many characters. Defaults to 60. */
  maxTitleLength?: number
  /** Require final titles and descriptions to match the route manifest exactly. */
  matchManifestMetadata?: boolean
  /** Routes that must exist and be indexable, including the homepage if listed. */
  requiredRoutes?: readonly string[]
  /** Report repeated descriptions on indexable pages. Defaults to true. */
  requireUniqueDescriptions?: boolean
}

export interface SiteAuditOptions {
  /** Allow a manifest card for a built noindex page and check its image. Redirects remain excluded. */
  allowNoindexCards?: boolean
  directory: string
  exclude?: readonly string[]
  expectedHeight?: number
  expectedWidth?: number
  /** Fail CI on warnings while preserving their reported severity. */
  failOnWarnings?: boolean
  /** Check production metadata, indexing rules and crawler access before deployment. */
  launch?: boolean | LaunchAuditOptions
  manifest?: OgRouteManifest | string
  maxImageBytes?: number
  requireUniqueImages?: boolean
  requireUniqueTitles?: boolean
  root?: string
  rules?: readonly AuditRule[]
  siteRules?: readonly AuditSiteRule[]
  siteUrl?: string | URL
}

export interface SiteAuditResult {
  directory: string
  errors: number
  issues: readonly AuditIssue[]
  pages: readonly AuditedPage[]
  passed: boolean
  warnings: number
}

export interface AuditIssueSummary {
  code: string
  count: number
  routes: readonly string[]
  severity: AuditSeverity
}

const issue = (
  page: Pick<AuditedPage, 'file' | 'route'>,
  code: string,
  message: string,
  severity: AuditSeverity = 'error'
): AuditIssue => ({ code, file: page.file, message, route: page.route, severity })

const readRouteManifest = async (
  value: OgRouteManifest | string,
  file: string
): Promise<OgRouteManifest | AuditIssue> => {
  try {
    const manifest: unknown = typeof value === 'string' ? JSON.parse(await readFile(file, 'utf8')) : value

    return parseRouteManifest(manifest)
  } catch (error) {
    const source = { file, route: '/' }

    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return issue(source, 'missing-route-manifest', `No OG route manifest found at ${file}.`)
    }

    const reason = error instanceof Error ? error.message : String(error)

    return issue(source, 'invalid-route-manifest', `Could not read the OG route manifest at ${file}. ${reason}`)
  }
}

const requiredMetadata = (page: AuditedPage, parsed: ParsedHtml, launch: boolean): AuditIssue[] => {
  if (page.redirect) return []

  const issues: AuditIssue[] = []
  const description = meta(parsed, 'description')
  const robots = robotsContent(parsed)

  if (!page.title) issues.push(issue(page, 'missing-title', 'Missing title element.'))

  if (!description) issues.push(issue(page, 'missing-description', 'Missing meta description.'))

  if (!robots) issues.push(issue(page, 'missing-robots', 'Missing robots metadata.'))

  if (parsed.h1Count !== 1) {
    issues.push(issue(page, 'invalid-h1-count', `Expected exactly one h1 element; found ${parsed.h1Count}.`))
  }

  if (!parsed.language) issues.push(issue(page, 'missing-html-language', 'Missing html lang attribute.'))

  if (!page.indexable) return issues

  const required = [
    ['canonical', page.canonical],
    ['og:type', meta(parsed, 'og:type')],
    ['og:title', meta(parsed, 'og:title')],
    ['og:description', meta(parsed, 'og:description')],
    ['og:url', meta(parsed, 'og:url')],
    ['og:image', page.image],
    ['og:image:width', meta(parsed, 'og:image:width')],
    ['og:image:height', meta(parsed, 'og:image:height')],
    ['og:image:alt', meta(parsed, 'og:image:alt')],
    ['twitter:card', meta(parsed, 'twitter:card')],
    ['twitter:url', meta(parsed, 'twitter:url')],
    ['twitter:title', meta(parsed, 'twitter:title')],
    ['twitter:description', meta(parsed, 'twitter:description')],
    ['twitter:image', meta(parsed, 'twitter:image')],
    ['twitter:image:alt', meta(parsed, 'twitter:image:alt')]
  ] as const

  for (const [name, value] of required) {
    if (!value) issues.push(issue(page, `missing-${name.replaceAll(':', '-')}`, `Missing ${name} metadata.`))
  }

  if (!parsed.schemaTypes.length && (!launch || !parsed.invalidSchemas)) {
    issues.push(issue(page, 'missing-json-ld', 'Missing valid JSON-LD structured data.', 'warning'))
  }

  return issues
}

/** Check that an indexable page's canonical URL is valid and names the page itself on the production origin. */
const canonicalIssues = (
  page: AuditedPage,
  canonical: string,
  route: string,
  launch: LaunchAuditOptions | undefined,
  siteUrl: URL | undefined
): AuditIssue[] => {
  const canonicalUrl = launch ? metadataUrl(canonical, true) : URL.parse(canonical, siteUrl?.href)

  if (!canonicalUrl) return [issue(page, 'invalid-canonical', 'Use a valid canonical URL for the published page.')]

  if (launch && canonicalUrl.hash) {
    return [issue(page, 'invalid-canonical', 'Remove the fragment from the canonical URL.')]
  }

  if (siteUrl && canonicalUrl.origin !== siteUrl.origin) {
    const external = launch?.externalCanonicals?.[route]

    return launch && (!external || canonicalUrl.href !== metadataUrl(external, true)?.href)
      ? [issue(page, 'canonical-origin-mismatch', `Expected a canonical URL on ${siteUrl.origin}.`)]
      : []
  }

  if (normalizeRoute(canonicalUrl.pathname) !== normalizeRoute(route)) {
    return [issue(page, 'canonical-route-mismatch', `Canonical path ${canonicalUrl.pathname} does not match ${route}.`)]
  }

  return []
}

const launchMetadata = (page: AuditedPage, parsed: ParsedHtml, options: LaunchAuditOptions): AuditIssue[] => {
  const issues = metadataProblems(parsed, 'launch').map(problem =>
    issue(page, problem.code, problem.message, problem.severity)
  )

  for (const [field, limit] of [
    ['title', options.maxTitleLength ?? 60],
    ['description', options.maxDescriptionLength ?? 160]
  ] as const) {
    const length = characterCount(page[field] ?? '')

    if (length > limit) {
      issues.push(
        issue(
          page,
          `long-${field}`,
          `The ${field} has ${length} characters, above the ${limit} character target.`,
          'warning'
        )
      )
    }
  }

  return issues
}

const imageMismatch = (image: string, expected: URL, route: string, siteUrl: URL | undefined): boolean => {
  const actual = URL.parse(image, URL.parse(route, siteUrl?.href ?? localBase)?.href)

  if (!actual) return true

  if (siteUrl) return actual.href !== expected.href

  // Without a site URL, an origin is only comparable when the page and manifest both name one.
  const bothAbsolute = [actual, expected].every(url => url.origin !== localBase)

  return (
    actual.pathname + actual.search !== expected.pathname + expected.search ||
    (bothAbsolute && actual.origin !== expected.origin)
  )
}

const auditManifest = (
  manifest: OgRouteManifest,
  file: string,
  siteUrl: URL | undefined,
  cardPages: readonly AuditedPage[],
  launch: LaunchAuditOptions | undefined
): AuditIssue[] => {
  const issues: AuditIssue[] = []
  const routes = new Set(cardPages.map(page => normalizePathname(page.route)))

  for (const { pathname } of Object.values(manifest.routes)) {
    if (!routes.has(normalizePathname(pathname))) {
      issues.push({
        code: 'orphan-route-card',
        file,
        message: 'Manifest route has no eligible built HTML page.',
        route: normalizeRoute(pathname),
        severity: 'warning'
      })
    }
  }

  for (const page of cardPages) {
    const manifestRoute = getRouteManifestRoute(manifest, page.route)

    if (!manifestRoute) {
      issues.push(issue(page, 'missing-route-card', 'Indexable route is missing from the OG route manifest.'))

      continue
    }

    if (launch?.matchManifestMetadata) {
      for (const field of ['title', 'description'] as const) {
        if (manifestRoute[field] && page[field] !== manifestRoute[field]) {
          issues.push(
            issue(page, `route-card-${field}-mismatch`, `The final ${field} differs from the OG route manifest.`)
          )
        }
      }
    }

    for (const type of manifestRoute.schemaTypes ?? []) {
      if (!page.schemaTypes.includes(type)) {
        issues.push(issue(page, 'missing-schema-type', `JSON-LD is missing required @type ${type}.`))
      }
    }

    const manifestImage = manifestRoute.images.find(image => image.primary && image.url)?.url

    if (launch && !manifestImage) {
      issues.push(issue(page, 'missing-route-image', 'The manifest has no primary image URL for this route.'))
    } else if (manifestImage && page.image) {
      const expectedImage = URL.parse(manifestImage, siteUrl?.href ?? localBase)

      if (!expectedImage) {
        issues.push(issue(page, 'invalid-route-image', 'The primary image URL in the manifest is invalid.'))
      } else if (imageMismatch(page.image, expectedImage, page.route, siteUrl)) {
        issues.push(
          issue(
            page,
            'route-card-image-mismatch',
            `Page social image ${page.image} does not match route manifest image ${siteUrl ? expectedImage.href : manifestImage}.`
          )
        )
      }
    }
  }

  return issues
}

/** `launch: true` turns on the launch checks with their defaults. */
const launchOptions = (launch: SiteAuditOptions['launch']): LaunchAuditOptions | undefined => {
  if (launch === true) return {}

  return launch === false ? undefined : launch
}

/** Audit built HTML, local social images, canonical consistency, and route-manifest coverage. */
export const auditSite = async (options: SiteAuditOptions): Promise<SiteAuditResult> => {
  const root = path.resolve(options.root ?? process.cwd())
  const directory = path.resolve(root, options.directory)
  const siteUrl = options.siteUrl ? new URL(options.siteUrl) : undefined
  const launch = launchOptions(options.launch)

  if (launch) {
    if (!siteUrl) throw new Error('Launch audits require a production siteUrl. Set siteUrl or pass --site-url.')

    try {
      assertPublicInspectionUrl(siteUrl)
    } catch (error) {
      throw new Error('Use a public HTTP or HTTPS siteUrl for launch audits.', { cause: error })
    }

    if (launch.matchManifestMetadata && !options.manifest) {
      throw new Error('matchManifestMetadata requires an OG route manifest.')
    }
  }

  const files: string[] = []

  for await (const file of glob('**/*.html', { cwd: directory, exclude: options.exclude ?? [] })) {
    files.push(path.resolve(directory, file))
  }

  files.sort()

  const manifestFile = typeof options.manifest === 'string' ? path.resolve(root, options.manifest) : '(manifest)'
  const loaded = options.manifest === undefined ? undefined : await readRouteManifest(options.manifest, manifestFile)
  const manifest = loaded && 'routes' in loaded ? loaded : undefined
  const cardPages: AuditedPage[] = []
  const pages: AuditedPage[] = []
  const issues: AuditIssue[] = []
  const auditImages = createImageAuditor(directory, siteUrl, options)

  if (!files.length) {
    issues.push(
      issue(
        { file: directory, route: '/' },
        'no-html-pages',
        'No HTML pages found. Check the build directory and exclusions.'
      )
    )
  }

  for (const file of files) {
    const parsed = parseHtml(await readFile(file, 'utf8'))
    const route = htmlFileRoute(file, directory)
    const robots = robotsContent(parsed)
    const pageCanonical = canonicals(parsed)[0]?.href
    const pageDescription = meta(parsed, 'description')
    const pageImage = meta(parsed, 'og:image')
    const pageRedirect = refreshRedirect(parsed)
    const twitterImage = meta(parsed, 'twitter:image')
    const title = parsed.titles[0]

    const alternates = parsed.links.flatMap(link => {
      const relationships = link.rel?.toLowerCase().split(/\s+/u) ?? []

      return relationships.includes('alternate') && link.href && link.hreflang
        ? [
            {
              href: link.href,
              language: link.hreflang
            }
          ]
        : []
    })

    const page: AuditedPage = {
      alternates,
      browser: browserMetadata(parsed),
      ...(pageCanonical ? { canonical: pageCanonical } : {}),
      ...(pageDescription ? { description: pageDescription } : {}),
      file,
      ...(pageImage ? { image: pageImage } : {}),
      indexable: !pageRedirect && !blocksIndexing(robots),
      ...(pageRedirect ? { redirect: pageRedirect } : {}),
      route,
      schemaTypes: parsed.schemaTypes,
      ...(title ? { title } : {}),
      ...(twitterImage ? { twitterImage } : {})
    }

    pages.push(page)

    issues.push(...requiredMetadata(page, parsed, Boolean(launch)))

    if (page.indexable) {
      if (launch) issues.push(...launchMetadata(page, parsed, launch))

      if (page.canonical) issues.push(...canonicalIssues(page, page.canonical, route, launch, siteUrl))
    }

    const trackedNoindex =
      !page.indexable &&
      options.allowNoindexCards &&
      !page.redirect &&
      manifest &&
      getRouteManifestRoute(manifest, route)

    if (page.indexable || trackedNoindex) {
      cardPages.push(page)

      if (!page.indexable && !page.image) issues.push(issue(page, 'missing-og-image', 'Missing og:image metadata.'))

      issues.push(...(await auditImages(page, key => meta(parsed, key))))
    }

    for (const rule of options.rules ?? []) {
      issues.push(...(await rule({ directory, page, ...(siteUrl ? { siteUrl } : {}) })))
    }
  }

  const indexable = pages.filter(page => page.indexable)
  const publicRoutes = new Set(indexable.map(page => normalizeRoute(page.route)))

  const duplicateIssues = (field: 'description' | 'title', enabled: boolean, code: string): void => {
    if (!enabled) return

    const values = new Map<string, AuditedPage[]>()

    for (const page of indexable) {
      const value = page[field]?.replaceAll(/\s+/gu, ' ')

      if (!value) continue

      const duplicates = values.get(value) ?? []

      duplicates.push(page)

      values.set(value, duplicates)
    }

    for (const [value, duplicates] of values) {
      if (duplicates.length < 2) continue

      for (const page of duplicates) {
        issues.push(issue(page, code, `Duplicate ${field} across ${duplicates.length} routes: ${value}`, 'warning'))
      }
    }
  }

  duplicateIssues('title', options.requireUniqueTitles ?? true, 'duplicate-title')

  if (launch) {
    duplicateIssues('description', launch.requireUniqueDescriptions ?? true, 'duplicate-description')

    if (pages.length && !publicRoutes.size) {
      issues.push(
        issue(
          { file: directory, route: '/' },
          'no-indexable-pages',
          'Every audited page redirects or blocks indexing. Check robots metadata.'
        )
      )
    }

    for (const route of launch.requiredRoutes ?? []) {
      if (publicRoutes.has(normalizeRoute(route))) continue

      issues.push(
        issue(
          { file: directory, route },
          'missing-indexable-route',
          'Required route is missing, excluded, redirecting or marked noindex.'
        )
      )
    }
  }

  if (loaded) {
    if ('routes' in loaded) issues.push(...auditManifest(loaded, manifestFile, siteUrl, cardPages, launch))
    else issues.push(loaded)
  }

  const configured = options.siteRules ?? []
  const rules = launch ? withStandardRules(configured) : configured

  for (const rule of rules) {
    issues.push(
      ...(await rule({
        directory,
        ...(launch ? { launch: true } : {}),
        pages,
        ...(siteUrl ? { siteUrl } : {})
      }))
    )
  }

  const errors = issues.filter(item => item.severity === 'error').length
  const warnings = issues.length - errors
  const passed = errors === 0 && (!options.failOnWarnings || warnings === 0)

  return { directory, errors, issues, pages, passed, warnings }
}

export interface SarifLog {
  $schema: string
  runs: readonly unknown[]
  version: '2.1.0'
}

/** Convert audit findings to SARIF for GitHub code scanning and other CI consumers. */
export const auditToSarif = (result: SiteAuditResult): SarifLog => ({
  $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
  runs: [
    {
      results: result.issues.map(item => ({
        level: item.severity,
        locations: [{ physicalLocation: { artifactLocation: { uri: item.file } } }],
        message: { text: `${item.route}: ${item.message}` },
        ruleId: item.code
      })),
      tool: {
        driver: {
          name: '@santi020k/og',
          rules: [...new Set(result.issues.map(item => item.code))].map(id => ({ id }))
        }
      }
    }
  ],
  version: '2.1.0'
})

/** Group repeated findings into a compact root-cause summary for CI and human reports. */
export const summarizeAuditIssues = (issues: readonly AuditIssue[]): AuditIssueSummary[] => {
  const summaries = new Map<string, { code: string; count: number; routes: Set<string>; severity: AuditSeverity }>()

  for (const item of issues) {
    const key = `${item.severity}:${item.code}`

    const current = summaries.get(key) ?? {
      code: item.code,
      count: 0,
      routes: new Set<string>(),
      severity: item.severity
    }

    current.count += 1

    current.routes.add(item.route)

    summaries.set(key, current)
  }

  const sorted = [...summaries.values()]
    .map(summary => ({
      code: summary.code,
      count: summary.count,
      routes: [...summary.routes].sort(),
      severity: summary.severity
    }))
    .sort((left, right) => {
      if (left.severity !== right.severity) return left.severity === 'error' ? -1 : 1

      return right.count - left.count || left.code.localeCompare(right.code)
    })

  return sorted
}

export {
  BUILD_DIFF_MARKER,
  type BuildDiff,
  type BuildDiffChange,
  type BuildDiffField,
  type BuildDiffMarkdownOptions,
  type BuildDiffOptions,
  type BuildDiffSeverity,
  type BuildPageSnapshot,
  buildDiffToMarkdown,
  diffBuilds
} from './build-diff.js'
