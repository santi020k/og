import { glob, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import type { AuditedPage, AuditIssue, AuditSeverity, AuditSiteRule, AuditSiteRuleContext } from './audit.js'
import { auditBrowserMetadata, type BrowserMetadataAuditRuleOptions } from './audit-browser.js'
import { normalizeRoute } from './audit-routes.js'
import { fileExists } from './files.js'
import type { PageAlternateMetadata } from './metadata.js'
import { parseSitemapXml } from './sitemap-xml.js'

export type { BrowserMetadataAuditRuleOptions } from './audit-browser.js'

export interface SitemapAuditRuleOptions {
  excludeRoutes?: readonly string[]
  filePatterns?: readonly string[]
  reportOrphans?: boolean
  severity?: AuditSeverity
}

export interface RobotsAuditRuleOptions {
  expectedSitemaps?: readonly string[]
  file?: string
  requiredDirectives?: readonly Readonly<{ name: string; value?: string }>[]
  requireSitemap?: boolean
  severity?: AuditSeverity
}

export interface AlternateLinksAuditRuleOptions {
  /** Match language tags and their resolved URLs together, including x-default. */
  expectedAlternates?: (page: AuditedPage) => readonly PageAlternateMetadata[]
  expectedHrefs?: (page: AuditedPage) => readonly string[]
  requireLinks?: boolean
  requireLocalTargets?: boolean
  requireXDefault?: boolean
  severity?: AuditSeverity
}

export interface RedirectsAuditRuleOptions {
  requireLocalTargets?: boolean
  severity?: AuditSeverity
}

export interface LlmsAuditRuleOptions {
  /** Compatibility copies that must exactly match the index file. */
  compatibilityFiles?: readonly string[]
  /** Full aggregated Markdown file. Set false to skip. Defaults to llms-full.txt. */
  fullFile?: false | string
  /** Compact link index. Defaults to llms.txt. */
  indexFile?: string
  /** Map an indexable page to its published Markdown path. Return undefined to skip a route. */
  markdownPath?: (page: AuditedPage) => string | undefined
  /** Require each Markdown page heading in the full file. */
  requireFullHeadings?: boolean
  /** Require each Markdown path in the compact index. */
  requireIndexLinks?: boolean
  severity?: AuditSeverity
}

export interface StandardAuditRulesOptions {
  alternates?: AlternateLinksAuditRuleOptions | false
  browser?: BrowserMetadataAuditRuleOptions | false
  llms?: LlmsAuditRuleOptions | false
  redirects?: RedirectsAuditRuleOptions | false
  robots?: RobotsAuditRuleOptions | false
  sitemap?: SitemapAuditRuleOptions | false
}

export interface StandardAuditRules {
  siteRules: readonly AuditSiteRule[]
}

// Mark rules so a launch audit can fill gaps without repeating a project's configured checks.
const standardRule = (name: keyof StandardAuditRulesOptions, run: AuditSiteRule): AuditSiteRule =>
  Object.assign(run, { standardRule: name })

const issue = (file: string, route: string, code: string, message: string, severity: AuditSeverity): AuditIssue => ({
  code,
  file,
  message,
  route,
  severity
})

const resolveUrl = (value: string, siteUrl: URL | undefined): URL => new URL(value, siteUrl ?? 'https://audit.invalid/')

const isLocalUrl = (url: URL, siteUrl: URL | undefined): boolean =>
  siteUrl ? url.origin === siteUrl.origin : url.origin === 'https://audit.invalid'

const localRoutes = (pages: readonly AuditedPage[]): Set<string> =>
  new Set(pages.map(page => normalizeRoute(page.route)))

const defaultMarkdownPath = (page: AuditedPage): string | undefined => {
  if (page.route === '/') return undefined

  return `${page.route.replace(/^\/+|\/+$/gu, '')}.md`
}

const safeSiteFile = (directory: string, configured: string): string => {
  const file = path.resolve(directory, configured)
  const relative = path.relative(directory, file)

  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Audit file must stay inside the built site: ${configured}`)
  }

  return file
}

/** Verify llms.txt, compatibility copies, per-route Markdown, and an optional full aggregate. */
export const createLlmsAuditRule =
  (options: LlmsAuditRuleOptions = {}): AuditSiteRule =>
  async context => {
    const indexName = options.indexFile ?? 'llms.txt'
    const fullName = options.fullFile === false ? undefined : (options.fullFile ?? 'llms-full.txt')
    const fullLabel = fullName ?? 'llms-full.txt'
    const indexFile = safeSiteFile(context.directory, indexName)
    const severity = options.severity ?? 'warning'

    if (!(await fileExists(indexFile))) {
      return [issue(indexFile, '/', 'missing-llms-index', `Missing AI-readable index: ${indexName}`, severity)]
    }

    const index = await readFile(indexFile, 'utf8')
    const issues: AuditIssue[] = []
    const fullFile = fullName ? safeSiteFile(context.directory, fullName) : undefined
    const full = fullFile && (await fileExists(fullFile)) ? await readFile(fullFile, 'utf8') : undefined

    if (fullFile && full === undefined) {
      issues.push(issue(fullFile, '/', 'missing-llms-full', `Missing AI-readable aggregate: ${fullLabel}`, severity))
    }

    for (const compatibilityName of options.compatibilityFiles ?? []) {
      const compatibilityFile = safeSiteFile(context.directory, compatibilityName)

      if (!(await fileExists(compatibilityFile))) {
        issues.push(
          issue(
            compatibilityFile,
            '/',
            'missing-llms-compatibility-file',
            `Missing AI-readable compatibility file: ${compatibilityName}`,
            severity
          )
        )
      } else if ((await readFile(compatibilityFile, 'utf8')) !== index) {
        issues.push(
          issue(
            compatibilityFile,
            '/',
            'llms-compatibility-mismatch',
            `${compatibilityName} must exactly match ${indexName}.`,
            severity
          )
        )
      }
    }

    const markdownPath = options.markdownPath ?? defaultMarkdownPath

    for (const page of context.pages.filter(candidate => candidate.indexable)) {
      const configuredPath = markdownPath(page)

      if (!configuredPath) continue

      const relativePath = configuredPath.replace(/^\/+/, '')
      const markdownFile = safeSiteFile(context.directory, relativePath)

      if (!(await fileExists(markdownFile))) {
        issues.push(
          issue(page.file, page.route, 'missing-route-markdown', `Missing route Markdown: /${relativePath}`, severity)
        )

        continue
      }

      if ((options.requireIndexLinks ?? true) && !index.includes(`/${relativePath}`)) {
        issues.push(
          issue(
            indexFile,
            page.route,
            'missing-llms-index-link',
            `${indexName} does not link to /${relativePath}.`,
            severity
          )
        )
      }

      if (full !== undefined && (options.requireFullHeadings ?? true)) {
        const markdown = await readFile(markdownFile, 'utf8')
        const heading = /^#\s+(.+)$/mu.exec(markdown)?.[1]?.trim()

        if (!heading) {
          issues.push(
            issue(
              markdownFile,
              page.route,
              'missing-markdown-title',
              'Route Markdown has no level-one heading.',
              severity
            )
          )
        } else if (!full.includes(`# ${heading}\n`) && !full.endsWith(`# ${heading}`)) {
          issues.push(
            issue(
              fullFile ?? context.directory,
              page.route,
              'missing-llms-full-page',
              `${fullLabel} does not include the heading from /${relativePath}.`,
              severity
            )
          )
        }
      }
    }

    return issues
  }

const sitemapFileExists = async (directory: string, url: URL): Promise<boolean> => {
  const target = safeSiteFile(directory, decodeURIComponent(url.pathname).replace(/^\/+/, ''))

  try {
    const resolved = safeSiteFile(await realpath(directory), await realpath(target))

    return (await stat(resolved)).isFile()
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false

    throw error
  }
}

/** Verify that sitemap XML files cover the built site's indexable routes. */
export const createSitemapAuditRule = (options: SitemapAuditRuleOptions = {}): AuditSiteRule =>
  standardRule('sitemap', async context => {
    const patterns = options.filePatterns ?? ['sitemap*.xml', '**/sitemap*.xml']
    const files = new Set<string>()

    for (const pattern of patterns) {
      for await (const file of glob(pattern, { cwd: context.directory })) files.add(file)
    }

    const severity = options.severity ?? (context.launch ? 'error' : 'warning')

    if (files.size === 0) {
      return [issue(context.directory, '/', 'missing-sitemap', 'No sitemap XML file was found.', severity)]
    }

    const sitemapRoutes = new Set<string>()
    const issues: AuditIssue[] = []

    for (const relative of [...files].sort()) {
      const file = path.resolve(context.directory, relative)
      const { index, locations } = parseSitemapXml(await readFile(file, 'utf8'))

      for (const value of locations) {
        try {
          const url = context.launch ? new URL(value) : resolveUrl(value, context.siteUrl)

          if (
            context.launch &&
            (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash)
          ) {
            issues.push(
              issue(
                file,
                '/',
                'invalid-sitemap-url',
                'Use an absolute HTTP or HTTPS URL without credentials or fragments.',
                'error'
              )
            )

            continue
          }

          if (!isLocalUrl(url, context.siteUrl)) continue

          if (index && context.launch && !(await sitemapFileExists(context.directory, url))) {
            issues.push(
              issue(
                file,
                '/',
                'missing-sitemap-file',
                `Sitemap index references a missing file at ${url.pathname}.`,
                severity
              )
            )
          }

          if (index || url.pathname.endsWith('.xml')) continue

          sitemapRoutes.add(normalizeRoute(url.pathname))
        } catch {
          issues.push(issue(file, '/', 'invalid-sitemap-url', `Invalid sitemap URL: ${value}`, 'error'))
        }
      }
    }

    const excluded = new Set((options.excludeRoutes ?? []).map(normalizeRoute))
    const pages = context.pages.filter(page => page.indexable && !excluded.has(normalizeRoute(page.route)))

    for (const page of pages) {
      if (!sitemapRoutes.has(normalizeRoute(page.route))) {
        issues.push(
          issue(
            page.file,
            page.route,
            'missing-sitemap-route',
            'Indexable route is missing from the sitemap.',
            severity
          )
        )
      }
    }

    if (options.reportOrphans ?? context.launch) {
      const routes = new Set(pages.map(page => normalizeRoute(page.route)))
      const sitemapFile = path.resolve(context.directory, [...files].sort()[0] ?? 'sitemap.xml')

      for (const route of sitemapRoutes) {
        if (!routes.has(route) && !excluded.has(route)) {
          issues.push(
            issue(
              sitemapFile,
              route,
              'orphan-sitemap-route',
              'Sitemap route has no built indexable HTML page.',
              severity
            )
          )
        }
      }
    }

    return issues
  })

interface RobotsDirective {
  name: string
  value: string
}

const robotsDirectives = (contents: string): RobotsDirective[] =>
  contents.split(/\r\n?|\n/u).flatMap(line => {
    const match = /^\s*([^#:\s]+)\s*:\s*([^#]*)/u.exec(line)

    return match ? [{ name: (match[1] ?? '').toLowerCase(), value: match[2]?.trim() ?? '' }] : []
  })

// Match literal path segments in order instead of backtracking over arbitrary wildcard patterns.
const matchesRobotsPath = (pattern: string, target: string): boolean => {
  const exact = pattern.endsWith('$')
  const [prefix = '', ...parts] = (exact ? pattern.slice(0, -1) : pattern).split('*')

  if (parts.length === 0) return exact ? target === prefix : target.startsWith(prefix)

  if (!target.startsWith(prefix)) return false

  const suffix = exact ? (parts.pop() ?? '') : ''
  let offset = prefix.length

  for (const part of parts) {
    const index = target.indexOf(part, offset)

    if (index < 0) return false

    offset = index + part.length
  }

  return offset + suffix.length <= target.length && target.endsWith(suffix)
}

// Evaluate the generic crawler only. Merge all wildcard groups, including groups shared with
// named agents. Compare case-sensitive URL paths and queries as published. Only encode literal
// non-ASCII characters, without crawler-specific escape normalization. The longest matching rule wins, with Allow winning equivalent matches.
const wildcardRules = (directives: readonly RobotsDirective[]): RobotsDirective[] => {
  const rules: RobotsDirective[] = []
  let wildcard = false
  let hasRules = false

  for (const directive of directives) {
    const { name, value } = directive

    if (name === 'user-agent') {
      wildcard = value === '*' || (wildcard && !hasRules)

      hasRules = false
    } else if (name === 'allow' || name === 'disallow') {
      hasRules = true

      if (wildcard && value.startsWith('/')) {
        rules.push({ name, value: value.replaceAll(/[\u{80}-\u{10FFFF}]+/gu, encodeURIComponent) })
      }
    }
  }

  return rules.sort((left, right) => right.value.length - left.value.length || left.name.localeCompare(right.name))
}

const blockedRobotsTargets = (
  context: AuditSiteRuleContext,
  directives: readonly RobotsDirective[],
  file: string,
  severity: AuditSeverity
): AuditIssue[] => {
  const rules = wildcardRules(directives)
  const issues: AuditIssue[] = []

  if (!rules.some(rule => rule.name === 'disallow')) return issues

  for (const page of context.pages) {
    if (!page.indexable) continue

    const pageUrl = resolveUrl(page.route, context.siteUrl)
    const targets = new Set([pageUrl.pathname])

    for (const image of [page.image, page.twitterImage]) {
      if (!image) continue

      const url = URL.parse(image, pageUrl.href)

      if (url && isLocalUrl(url, context.siteUrl)) targets.add(url.pathname + url.search)
    }

    for (const target of targets) {
      const rule = rules.find(candidate => matchesRobotsPath(candidate.value, target))

      if (rule?.name !== 'disallow') continue

      issues.push(
        issue(
          file,
          page.route,
          target === pageUrl.pathname ? 'robots-blocked-route' : 'robots-blocked-image',
          `robots.txt blocks ${target} for User-agent: * with Disallow: ${rule.value}.`,
          severity
        )
      )
    }
  }

  return issues
}

/** Verify robots.txt directives. Launch audits also check generic crawler access and local sitemap files. */
export const createRobotsAuditRule = (options: RobotsAuditRuleOptions = {}): AuditSiteRule =>
  standardRule('robots', async context => {
    const file = path.resolve(context.directory, options.file ?? 'robots.txt')
    const severity = options.severity ?? 'error'
    let contents: string

    try {
      contents = await readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [issue(file, '/', 'missing-robots-file', 'Missing robots.txt file.', severity)]
      }

      throw error
    }

    const issues: AuditIssue[] = []
    const parsedDirectives = robotsDirectives(contents)

    if (!parsedDirectives.some(directive => directive.name === 'user-agent' && (!context.launch || directive.value))) {
      issues.push(issue(file, '/', 'missing-robots-user-agent', 'robots.txt has no User-agent directive.', severity))
    }

    if (context.launch) issues.push(...blockedRobotsTargets(context, parsedDirectives, file, severity))

    for (const required of options.requiredDirectives ?? []) {
      const found = parsedDirectives.some(
        directive =>
          directive.name === required.name.toLowerCase() &&
          (required.value === undefined || directive.value === required.value)
      )

      if (!found) {
        const expected = required.value === undefined ? required.name : `${required.name}: ${required.value}`

        issues.push(
          issue(
            file,
            '/',
            'missing-robots-directive',
            `robots.txt is missing required directive: ${expected}`,
            severity
          )
        )
      }
    }

    if (options.requireSitemap ?? true) {
      const directives = parsedDirectives.filter(directive => directive.name === 'sitemap')
      const sitemapUrls = new Set<string>()

      if (directives.length === 0) {
        issues.push(issue(file, '/', 'missing-robots-sitemap', 'robots.txt has no Sitemap directive.', severity))
      }

      for (const { value } of directives) {
        if (!value || (context.launch && !/^https?:\/\/[^/\s\\][^\s\\]*$/iu.test(value))) {
          issues.push(issue(file, '/', 'invalid-robots-sitemap', `Invalid Sitemap URL: ${value}`, 'error'))

          continue
        }

        try {
          const url = resolveUrl(value, context.siteUrl)

          sitemapUrls.add(url.href)

          if (
            context.launch &&
            isLocalUrl(url, context.siteUrl) &&
            !(await sitemapFileExists(context.directory, url))
          ) {
            issues.push(
              issue(file, '/', 'missing-robots-sitemap-file', `Sitemap has no built file: ${value}`, severity)
            )
          }
        } catch {
          issues.push(issue(file, '/', 'invalid-robots-sitemap', `Invalid Sitemap URL: ${value}`, 'error'))
        }
      }

      for (const expected of options.expectedSitemaps ?? []) {
        const expectedUrl = resolveUrl(expected, context.siteUrl).href

        if (!sitemapUrls.has(expectedUrl)) {
          issues.push(
            issue(
              file,
              '/',
              'missing-robots-sitemap',
              `robots.txt is missing configured Sitemap: ${expectedUrl}`,
              severity
            )
          )
        }
      }
    }

    return issues
  })

/** Verify hreflang alternates, uniqueness, and optional local target coverage. */
export const createAlternateLinksAuditRule = (options: AlternateLinksAuditRuleOptions = {}): AuditSiteRule =>
  standardRule('alternates', context => {
    const issues: AuditIssue[] = []
    const routes = localRoutes(context.pages)
    const severity = options.severity ?? 'warning'

    for (const page of context.pages.filter(candidate => candidate.indexable)) {
      const alternateHrefs = new Set<string>()
      const hrefByLanguage = new Map<string, string>()

      if (page.alternates.length === 0 && options.requireLinks) {
        issues.push(issue(page.file, page.route, 'missing-alternate-links', 'Page has no hreflang links.', severity))
      }

      const languages = new Set<string>()

      for (const alternate of page.alternates) {
        const language = alternate.language.toLowerCase()

        if (languages.has(language)) {
          issues.push(
            issue(
              page.file,
              page.route,
              'duplicate-alternate-language',
              `Duplicate hreflang value: ${alternate.language}`,
              'error'
            )
          )
        }

        languages.add(language)

        try {
          const url = resolveUrl(alternate.href, context.siteUrl)

          alternateHrefs.add(url.href)

          hrefByLanguage.set(language, url.href)

          if (
            (options.requireLocalTargets ?? true) &&
            isLocalUrl(url, context.siteUrl) &&
            !routes.has(normalizeRoute(url.pathname))
          ) {
            issues.push(
              issue(
                page.file,
                page.route,
                'missing-alternate-target',
                `Alternate target has no built HTML page: ${url.pathname}`,
                severity
              )
            )
          }
        } catch {
          issues.push(
            issue(page.file, page.route, 'invalid-alternate-url', `Invalid alternate URL: ${alternate.href}`, 'error')
          )
        }
      }

      for (const expected of options.expectedHrefs?.(page) ?? []) {
        const expectedUrl = resolveUrl(expected, context.siteUrl).href

        if (!alternateHrefs.has(expectedUrl)) {
          issues.push(
            issue(
              page.file,
              page.route,
              'missing-configured-alternate',
              `Page is missing configured alternate: ${expectedUrl}`,
              severity
            )
          )
        }
      }

      for (const { href, language } of options.expectedAlternates?.(page) ?? []) {
        const expectedUrl = resolveUrl(String(href), context.siteUrl).href

        if (hrefByLanguage.get(language.toLowerCase()) !== expectedUrl) {
          issues.push(
            issue(
              page.file,
              page.route,
              'missing-configured-alternate',
              `Expected hreflang "${language}" to link to ${expectedUrl}.`,
              severity
            )
          )
        }
      }

      if (options.requireXDefault && !languages.has('x-default')) {
        issues.push(issue(page.file, page.route, 'missing-x-default', 'Page has no x-default alternate.', severity))
      }
    }

    return issues
  })

/** Follow local redirects from a route and report whether the chain returns to a route it already visited. */
const redirectLoops = (route: string, target: string, redirects: ReadonlyMap<string, string>): boolean => {
  const visited = new Set<string>([route])
  let destination: string | undefined = target

  while (destination !== undefined) {
    if (visited.has(destination)) return true

    visited.add(destination)

    destination = redirects.get(destination)
  }

  return false
}

/** Verify redirect targets, detect loops, and optionally require local targets to exist. */
export const createRedirectsAuditRule = (options: RedirectsAuditRuleOptions = {}): AuditSiteRule =>
  standardRule('redirects', context => {
    const issues: AuditIssue[] = []
    const routes = localRoutes(context.pages)
    const severity = options.severity ?? 'warning'
    const redirects = new Map<string, string>()

    for (const page of context.pages) {
      if (!page.redirect) continue

      try {
        const url = resolveUrl(page.redirect, resolveUrl(page.route, context.siteUrl))

        if (isLocalUrl(url, context.siteUrl)) {
          redirects.set(normalizeRoute(page.route), normalizeRoute(url.pathname))
        }
      } catch {
        // Invalid URLs are reported against their source page below.
      }
    }

    for (const page of context.pages.filter(candidate => candidate.redirect)) {
      try {
        const url = resolveUrl(page.redirect ?? '', resolveUrl(page.route, context.siteUrl))
        const target = normalizeRoute(url.pathname)
        const loop = isLocalUrl(url, context.siteUrl) && redirectLoops(normalizeRoute(page.route), target, redirects)

        if (loop) {
          issues.push(issue(page.file, page.route, 'redirect-loop', 'Redirect chain contains a loop.', 'error'))
        } else if ((options.requireLocalTargets ?? true) && isLocalUrl(url, context.siteUrl) && !routes.has(target)) {
          issues.push(
            issue(
              page.file,
              page.route,
              'missing-redirect-target',
              `Redirect target has no built HTML page: ${url.pathname}`,
              severity
            )
          )
        }
      } catch {
        issues.push(
          issue(page.file, page.route, 'invalid-redirect-url', `Invalid redirect URL: ${page.redirect ?? ''}`, 'error')
        )
      }
    }

    return issues
  })

/** Verify favicons, the web app manifest, theme-color, viewport and charset. */
export const createBrowserMetadataAuditRule = (options: BrowserMetadataAuditRuleOptions = {}): AuditSiteRule =>
  standardRule('browser', context => auditBrowserMetadata(context, options))

/** Opt into the standard sitemap, robots, alternate-link, redirect, browser metadata, and optional llms rule bundle. */
export const standardAuditRules = (options: StandardAuditRulesOptions = {}): StandardAuditRules => ({
  siteRules: [
    ...(options.sitemap === false ? [] : [createSitemapAuditRule(options.sitemap)]),
    ...(options.robots === false ? [] : [createRobotsAuditRule(options.robots)]),
    ...(options.alternates === false ? [] : [createAlternateLinksAuditRule(options.alternates)]),
    ...(options.redirects === false ? [] : [createRedirectsAuditRule(options.redirects)]),
    ...(options.browser === false ? [] : [createBrowserMetadataAuditRule(options.browser)]),
    ...(options.llms ? [createLlmsAuditRule(options.llms)] : [])
  ]
})
