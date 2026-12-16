import { blocksIndexing, canonicals, meta, metaValues, type ParsedHtml } from './html.js'
import { assertPublicInspectionUrl } from './public-url.js'

interface MetadataProblem {
  code: string
  label: string
  message: string
  severity: 'error' | 'warning'
}

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

export const characterCount = (text: string): number => {
  let length = 0

  for (const segment of graphemes.segment(text)) {
    if (segment.segment) length += 1
  }

  return length
}

export const metadataUrl = (value: string, launch: boolean, image = false): URL | undefined => {
  // Local previews may use relative asset paths. A release must publish absolute URLs.
  if ((launch || !image) && !/^https?:\/\/[^/\s\\][^\s\\]*$/iu.test(value)) return undefined

  try {
    const url = new URL(value, 'https://inspect.invalid/')

    if (launch) assertPublicInspectionUrl(url)

    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return undefined

    return url
  } catch {
    return undefined
  }
}

const singleValueKeys = [
  'description',
  'og:title',
  'og:description',
  'og:type',
  'og:url',
  'twitter:card',
  'twitter:url',
  'twitter:title',
  'twitter:description'
] as const

/** Problems shared by built-site launch audits and single-page inspection. */
export const metadataProblems = (
  parsed: ParsedHtml,
  mode: 'inspect' | 'launch',
  pageUrl?: string
): MetadataProblem[] => {
  const problems: MetadataProblem[] = []
  const canonical = canonicals(parsed)
  const launch = mode === 'launch'

  const report = (code: string, label: string, message: string, severity: 'error' | 'warning' = 'error'): void => {
    problems.push({ code, label, message, severity })
  }

  const checkCount = (key: string, values: string[]): void => {
    if (values.length < 2) return

    const redundant = key.includes(':') && new Set(values).size === 1

    if (redundant && !launch) return

    report(
      `multiple-${key.replaceAll(':', '-')}`,
      key,
      `Found ${values.length} declarations for ${key}. Keep only one.`,
      redundant ? 'warning' : 'error'
    )
  }

  checkCount('title', parsed.titles)

  checkCount('canonical', canonical.map(link => link.href ?? ''))

  for (const key of singleValueKeys) checkCount(key, metaValues(parsed, key))

  if (metaValues(parsed, 'googlebot').some(blocksIndexing)) {
    report('googlebot-noindex', 'Indexing', 'Googlebot metadata blocks indexing of this page.')
  }

  if (parsed.invalidSchemas > 0) {
    report('invalid-json-ld', 'Structured data', `Found ${parsed.invalidSchemas} invalid JSON-LD block(s). Supply a JSON object or array.`)
  }

  const card = meta(parsed, 'twitter:card')

  if (card && !['summary', 'summary_large_image', 'app', 'player'].includes(card)) {
    report('invalid-twitter-card', 'twitter:card', `Unknown X card type "${card}".`)
  }

  for (const dimension of ['width', 'height']) {
    const key = `og:image:${dimension}`
    const value = meta(parsed, key)

    if (value && (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)) {
      report(`invalid-og-image-${dimension}`, key, `${key} must be a positive integer.`)
    }
  }

  const target = canonical[0]?.href
  // Search engines resolve a relative canonical against the page. A release must still publish an absolute one.
  const resolved = launch || !target ? target : URL.parse(target, pageUrl)?.href
  const expected = resolved ? metadataUrl(resolved, launch) : undefined

  if (!launch && target) {
    if (!expected) {
      report('invalid-canonical', 'Canonical URL', 'Use an absolute HTTP or HTTPS URL for the published page.')
    } else if (!/^https?:\/\//iu.test(target)) {
      report('relative-canonical', 'Canonical URL', `Prefer the absolute URL ${expected.href}.`, 'warning')
    }
  }

  for (const key of ['og:url', 'twitter:url', 'og:image', 'twitter:image']) {
    const value = meta(parsed, key)

    if (!value) continue

    const image = key.endsWith(':image')
    const url = metadataUrl(value, launch, image)
    const code = key.replaceAll(':', '-')

    if (!url) {
      const requirement = launch ? 'a public, absolute HTTP or HTTPS URL' : 'an HTTP or HTTPS URL'

      report(`invalid-${code}`, key, `${key} must be ${requirement} without credentials.`)
    } else if (!image && expected && url.href !== expected.href) {
      report(`${code}-mismatch`, key, `${key} must match the canonical URL ${expected.href}.`)
    }
  }

  return problems
}
