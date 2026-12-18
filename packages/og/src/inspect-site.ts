import { mapConcurrent } from './concurrency.js'
import { blocksIndexing } from './html.js'
import {
  fetchWithRedirects,
  type InspectFetchOptions,
  normalizeInputUrl,
  readLimited,
  resolveUrl
} from './inspect-fetch.js'
import { inspectUrl } from './inspect-page.js'
import {
  check,
  type InspectionCheck,
  type InspectionStatus,
  type InspectUrlOptions,
  scoreInspectionChecks,
  type UrlInspection
} from './inspect-types.js'
import { parseSitemapXml } from './sitemap-xml.js'

export interface InspectSiteOptions extends InspectUrlOptions {
  /** Pages inspected at once. Defaults to 4. */
  concurrency?: number
  /** Most pages to inspect. Defaults to 50. */
  limit?: number
  /** Read more pages from the site's sitemap. Defaults to true when one URL is given. */
  sitemap?: boolean
}

export interface SiteInspectionFailure {
  error: string
  url: string
}

export interface SiteInspection {
  /** Problems that only show across pages, such as repeated titles. */
  checks: readonly InspectionCheck[]
  failures: readonly SiteInspectionFailure[]
  pages: readonly UrlInspection[]
  /**
   * The lowest score among the pages and the checks across pages, which are scored like one more page. 0 when a
   * page could not be inspected.
   */
  score: number
  /** Sitemaps read to find the pages. */
  sitemaps: readonly string[]
  summary: Readonly<Record<InspectionStatus, number>>
}

const maxSitemapBytes = 10_000_000
const maxSitemaps = 20

/** Read page URLs from the sitemaps in robots.txt, or from /sitemap-index.xml and /sitemap.xml. */
const sitemapPages = async (
  site: URL,
  options: InspectFetchOptions,
  limit: number,
  timeout: number
): Promise<{ pages: string[]; sitemaps: string[] }> => {
  const read = async (url: URL, accept: string): Promise<{ text: string; url: URL } | undefined> => {
    try {
      const { response, url: final } = await fetchWithRedirects(url, options, AbortSignal.timeout(timeout), accept)

      if (!response.ok) return undefined

      return { text: new TextDecoder().decode(await readLimited(response, maxSitemapBytes)), url: final }
    } catch {
      return undefined
    }
  }

  const fallback = ['/sitemap-index.xml', '/sitemap.xml'].map(file => new URL(file, site).href)
  const robots = await read(new URL('/robots.txt', site), 'text/plain')

  const listed = [...(robots?.text ?? '').matchAll(/^\s*sitemap\s*:\s*(\S+)/gimu)].flatMap(
    ([, value]) => URL.parse(value ?? '', site.href)?.href ?? []
  )

  // A robots file can list a sitemap that no longer exists, so the usual names come last.
  const pending = [...listed, ...fallback]
  const pages = new Set<string>()
  const sitemaps: string[] = []
  const seen = new Set<string>()

  while (pending.length > 0 && pages.size < limit && seen.size < maxSitemaps) {
    const sitemap = pending.shift()

    if (!sitemap || seen.has(sitemap)) continue

    seen.add(sitemap)

    const source = await read(new URL(sitemap), 'application/xml,text/xml')

    if (!source) continue

    sitemaps.push(sitemap)

    const parsed = parseSitemapXml(source.text)
    const { index } = parsed
    const locations = parsed.locations.flatMap(value => URL.parse(value)?.href ?? [])
    // A site that redirects to another host, such as www, lists its pages there. A shared sitemap can also
    // list other hosts, which belong to other sites.
    const ownOrigins = new Set([site.origin, source.url.origin])

    // Read an index's sitemaps next, in the order it lists them.
    if (index) pending.unshift(...locations)
    else {
      for (const location of locations) {
        if (ownOrigins.has(new URL(location).origin) && pages.size < limit) pages.add(location)
      }
    }

    // The first readable sitemap or index is the site's own; the fallbacks would only repeat it.
    if (!index) pending.splice(0, pending.length, ...pending.filter(item => !fallback.includes(item)))
    else for (const item of fallback) seen.add(item)
  }

  return { pages: [...pages], sitemaps }
}

const shorten = (text: string): string => (text.length > 80 ? `${text.slice(0, 77)}...` : text)

/** Find values that several indexable pages share, where each page needs its own. */
const repeatedValues = (pages: readonly UrlInspection[]): InspectionCheck[] => {
  const fields = [
    ['title', 'Title', (page: UrlInspection) => page.metadata.title],
    ['description', 'Meta description', (page: UrlInspection) => page.metadata.description],
    ['canonical', 'Canonical URL', (page: UrlInspection) => resolveUrl(page.metadata.canonical, page.finalUrl)],
    ['og-image', 'og:image', (page: UrlInspection) => resolveUrl(page.metadata.openGraph['og:image'], page.finalUrl)]
  ] as const

  if (pages.length < 2) return []

  return fields.flatMap(([code, label, value]) => {
    const groups = new Map<string, string[]>()

    for (const page of pages) {
      const key = value(page)?.trim()

      if (key) groups.set(key, [...(groups.get(key) ?? []), page.finalUrl])
    }

    const repeated = [...groups.entries()].filter(([, urls]) => urls.length > 1)

    if (repeated.length === 0) return [check('pass', `unique-${code}`, label, `Every page has its own ${label}.`)]

    // Sharing one card is common, while a shared title or canonical hides pages from search.
    return repeated.map(([text, urls]) =>
      check(
        code === 'og-image' ? 'warning' : 'error',
        `duplicate-${code}`,
        label,
        `${urls.length} pages share "${shorten(text)}": ${urls.join(', ')}`
      )
    )
  })
}

/**
 * Inspect several pages of a deployed site, from its sitemap or a list, and compare them.
 * Every request, including robots.txt and sitemaps, passes through authorizeUrl.
 */
export const inspectSite = async (
  input: string | URL | readonly (string | URL)[],
  options: InspectSiteOptions = {}
): Promise<SiteInspection> => {
  const list: readonly (string | URL)[] = typeof input === 'string' || input instanceof URL ? [input] : input
  const inputs = list.map(value => normalizeInputUrl(value))
  const limit = options.limit ?? 50
  const concurrency = options.concurrency ?? 4
  const [first] = inputs

  if (!first) throw new Error('Inspect at least one URL.')

  for (const [name, value] of [
    ['page limit', limit],
    ['concurrency', concurrency]
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`The ${name} must be a positive integer.`)
  }

  const fetchOptions: InspectFetchOptions = {
    ...(options.authorizeUrl ? { authorizeUrl: options.authorizeUrl } : {}),
    fetcher: options.fetcher ?? ((resource, init) => fetch(resource, init)),
    maxRedirects: options.maxRedirects ?? 5
  }

  const discovered =
    (options.sitemap ?? inputs.length === 1)
      ? await sitemapPages(first, fetchOptions, limit, options.timeoutMilliseconds ?? 10_000)
      : { pages: [], sitemaps: [] }

  const urls = [...new Set([...inputs.map(url => url.href), ...discovered.pages])].slice(0, limit)
  const failures: SiteInspectionFailure[] = []

  const results = await mapConcurrent(urls, concurrency, async url => {
    try {
      return await inspectUrl(url, options)
    } catch (error) {
      failures.push({ error: error instanceof Error ? error.message : String(error), url })

      return undefined
    }
  })

  // A redirect can lead two listed URLs to one page, so compare each final page once.
  const pages = [...new Map(results.flatMap(page => (page ? [[page.finalUrl, page] as const] : []))).values()]
  const checks = repeatedValues(pages.filter(page => !blocksIndexing(page.metadata.robots ?? '')))
  const summary = { error: failures.length, pass: 0, warning: 0 }

  for (const item of [...checks, ...pages.flatMap(page => page.checks)]) summary[item.status] += 1

  const scores = [...pages.map(page => page.score), ...(checks.length ? [scoreInspectionChecks(checks)] : [])]

  return {
    checks,
    failures: failures.sort((left, right) => left.url.localeCompare(right.url)),
    pages,
    score: failures.length > 0 || scores.length === 0 ? 0 : Math.min(...scores),
    sitemaps: discovered.sitemaps,
    summary
  }
}
