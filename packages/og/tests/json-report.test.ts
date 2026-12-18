import { describe, expect, test } from 'vitest'

import type { SiteAuditResult } from '../src/audit.js'
import type { SiteInspection } from '../src/inspect-site.js'
import type { UrlInspection } from '../src/inspect-types.js'
import { compactAuditReport, compactSiteInspection, formatJson } from '../src/json-report.js'

const page = (url: string): UrlInspection => ({
  checks: [
    { code: 'title', label: 'Title', message: 'The page has a title.', status: 'pass' },
    { code: 'missing-og-image', label: 'Image', message: 'Add og:image.', status: 'error' },
    { code: 'long-description', label: 'Description', message: 'Shorten it.', status: 'warning' }
  ],
  elapsedMilliseconds: 12,
  finalUrl: url,
  metadata: {
    browser: { appleIcons: [], icons: [] },
    h1Count: 1,
    openGraph: { 'og:title': 'Home' }
  } as unknown as UrlInspection['metadata'],
  redirects: [],
  requestedUrl: url,
  responseStatus: 200,
  score: 70,
  summary: { error: 1, pass: 1, warning: 1 }
})

describe('compact JSON reports', () => {
  test('keep every audit issue and count the pages instead of listing them', () => {
    const issue = {
      code: 'missing-og-image',
      file: 'dist/index.html',
      message: 'Missing.',
      route: '/',
      severity: 'error'
    }

    const result = {
      directory: 'dist',
      errors: 1,
      issues: [issue],
      pages: [{ route: '/' }, { route: '/docs/' }],
      passed: false,
      warnings: 0
    } as unknown as SiteAuditResult

    expect(compactAuditReport(result)).toEqual({
      directory: 'dist',
      errors: 1,
      issues: [issue],
      pageCount: 2,
      passed: false,
      warnings: 0
    })
  })

  test('keep the checks that did not pass and drop page metadata', () => {
    const site: SiteInspection = {
      checks: [
        { code: 'duplicate-title', label: 'Titles', message: 'Two pages share a title.', status: 'warning' },
        { code: 'unique-descriptions', label: 'Descriptions', message: 'Every description differs.', status: 'pass' }
      ],
      failures: [{ error: 'timeout', url: 'https://example.com/slow/' }],
      pages: [page('https://example.com/')],
      score: 70,
      sitemaps: ['https://example.com/sitemap.xml'],
      summary: { error: 1, pass: 2, warning: 2 }
    }

    const compact = compactSiteInspection(site)

    expect(compact.checks.map(item => item.code)).toEqual(['duplicate-title'])

    expect(compact.failures).toEqual(site.failures)

    expect(compact.pages).toEqual([
      {
        checks: [page('https://example.com/').checks[1], page('https://example.com/').checks[2]],
        finalUrl: 'https://example.com/',
        requestedUrl: 'https://example.com/',
        responseStatus: 200,
        score: 70,
        summary: { error: 1, pass: 1, warning: 1 }
      }
    ])
  })

  test('print one line when compact', () => {
    expect(formatJson({ a: [1] }, true)).toBe('{"a":[1]}\n')

    expect(formatJson({ a: [1] }, false)).toBe('{\n  "a": [\n    1\n  ]\n}\n')
  })
})
