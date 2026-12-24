import type { SiteAuditResult } from './audit.js'
import type { SiteInspection } from './inspect-site.js'
import type { InspectionCheck, UrlInspection } from './inspect-types.js'

/**
 * An audit report without the metadata of every page. It keeps every issue and the totals, so tools such as
 * Quality's santi-og-json parser read the same findings from a report that does not grow with the site.
 */
export type CompactAuditReport = Omit<SiteAuditResult, 'pages'> & { pageCount: number }

/** A page inspection without its metadata and image details, listing only the checks that did not pass. */
export type CompactUrlInspection = Pick<
  UrlInspection,
  'checks' | 'finalUrl' | 'requestedUrl' | 'responseStatus' | 'score' | 'summary'
>

export type CompactSiteInspection = Omit<SiteInspection, 'pages'> & { pages: CompactUrlInspection[] }

const problems = (checks: readonly InspectionCheck[]): InspectionCheck[] =>
  checks.filter(item => item.status !== 'pass')

export const compactAuditReport = ({ pages, ...result }: SiteAuditResult): CompactAuditReport => ({
  ...result,
  pageCount: pages.length
})

export const compactUrlInspection = (page: UrlInspection): CompactUrlInspection => ({
  checks: problems(page.checks),
  finalUrl: page.finalUrl,
  requestedUrl: page.requestedUrl,
  responseStatus: page.responseStatus,
  score: page.score,
  summary: page.summary
})

export const compactSiteInspection = (site: SiteInspection): CompactSiteInspection => ({
  ...site,
  checks: problems(site.checks),
  pages: site.pages.map(compactUrlInspection)
})

/** Print a report as indented JSON, or on one line with `compact`. */
export const formatJson = (value: unknown, compact: boolean): string =>
  `${compact ? JSON.stringify(value) : JSON.stringify(value, null, 2)}\n`
