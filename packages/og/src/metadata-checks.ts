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

// Object types from the Open Graph protocol, plus product, which Facebook and Pinterest read.
const openGraphTypes = new Set([
  'article',
  'book',
  'music.album',
  'music.playlist',
  'music.radio_station',
  'music.song',
  'product',
  'profile',
  'video.episode',
  'video.movie',
  'video.other',
  'video.tv_show',
  'website'
])

const isoDateTime = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/u

/**
 * Read an ISO 8601 date the same way on every machine. Date.parse reads a date-time without an offset in the
 * machine's own timezone, so CI and a laptop could disagree. Here, a value without an offset counts as UTC.
 */
const isoTime = (value: string): number | undefined => {
  const match = isoDateTime.exec(value)

  if (!match) return undefined

  // Optional groups that did not match are undefined, which count as zero.
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = [1, 2, 3, 4, 5, 6].map(group =>
    Number(match[group] ?? 0)
  )

  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second))

  // Date.UTC moves 2026-02-30 to March, which is not the date the page names.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return undefined
  }

  const zone = match[8] ?? 'Z'
  const offset =
    zone === 'Z' ? 0 : (zone.startsWith('-') ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(-2)))

  return date.getTime() + Math.round(Number(`0.${match[7] ?? '0'}`) * 1000) - offset * 60_000
}

const positiveInteger = (value: string | undefined): number | undefined =>
  value && /^\d+$/u.test(value) && Number(value) > 0 ? Number(value) : undefined

/** Recommendations that make a page share and index well, beyond the required tags. */
const qualityProblems = (
  parsed: ParsedHtml,
  report: (code: string, label: string, message: string, severity?: 'error' | 'warning') => void
): void => {
  const type = meta(parsed, 'og:type')

  if (type && !openGraphTypes.has(type.toLowerCase())) {
    report(
      'invalid-og-type',
      'og:type',
      `Unknown Open Graph type "${type}". Use website, article, profile or another protocol type.`,
      'warning'
    )
  }

  if (!meta(parsed, 'og:site_name'))
    report('missing-og-site-name', 'og:site_name', 'Add og:site_name so shares show the site name.', 'warning')

  const locale = meta(parsed, 'og:locale')

  if (locale && !/^[a-z]{2,3}_[A-Z]{2}$/u.test(locale)) {
    report(
      'invalid-og-locale',
      'og:locale',
      `og:locale "${locale}" must use the language_TERRITORY form, such as en_US.`,
      'warning'
    )
  } else if (locale && parsed.language) {
    const language = parsed.language.split('-')[0]?.toLowerCase()

    if (language && locale.split('_')[0] !== language) {
      report(
        'og-locale-mismatch',
        'og:locale',
        `og:locale ${locale} does not match the page language ${parsed.language}.`,
        'warning'
      )
    }
  }

  const times = ['published', 'modified'].map(name => {
    const key = `article:${name}_time`
    const value = meta(parsed, key)
    const time = value ? isoTime(value) : undefined

    if (value && time === undefined) {
      report(
        `invalid-article-${name}-time`,
        key,
        `${key} must be an ISO 8601 date, such as 2026-01-31T09:00:00Z.`,
        'warning'
      )
    }

    return time
  })

  const [published, modified] = times

  if (type?.toLowerCase() === 'article' && !meta(parsed, 'article:published_time')) {
    report(
      'missing-article-published-time',
      'article:published_time',
      'Add article:published_time to article pages.',
      'warning'
    )
  }

  if (published !== undefined && modified !== undefined && modified < published) {
    report(
      'article-modified-before-published',
      'article:modified_time',
      'article:modified_time is earlier than article:published_time.',
      'warning'
    )
  }

  const title = parsed.titles[0]?.trim()
  const description = meta(parsed, 'description')?.trim()

  if (title && title.toLowerCase() === description?.toLowerCase()) {
    report(
      'description-repeats-title',
      'Meta description',
      'The description repeats the title. Summarize the page instead.',
      'warning'
    )
  }

  const image = meta(parsed, 'og:image')
  const canonical = canonicals(parsed)[0]?.href

  if (image?.startsWith('http://') && canonical?.startsWith('https://')) {
    report(
      'insecure-og-image',
      'og:image',
      'The page uses HTTPS, but og:image uses HTTP. Some apps block insecure images.',
      'warning'
    )
  }

  const width = positiveInteger(meta(parsed, 'og:image:width'))
  const height = positiveInteger(meta(parsed, 'og:image:height'))
  const card = meta(parsed, 'twitter:card')

  if (!width || !height) return

  if (card === 'summary_large_image') {
    const ratio = width / height

    if (width < 300 || height < 157) {
      report(
        'small-og-image',
        'og:image',
        `Large X cards need at least 300×157 pixels; the image is ${width}×${height}.`,
        'warning'
      )
    } else if (ratio < 1.75 || ratio > 2.1) {
      report(
        'og-image-aspect-ratio',
        'og:image',
        `Large cards are cropped to 1.91:1, and this ${width}×${height} image is ${ratio.toFixed(2)}:1. Use 1200×630.`,
        'warning'
      )
    } else if (width < 1200) {
      report(
        'small-og-image',
        'og:image',
        `${width}×${height} may look blurry on large screens. Use 1200×630.`,
        'warning'
      )
    }
  } else if (card === 'summary' && (width < 144 || height < 144)) {
    report(
      'small-og-image',
      'og:image',
      `Summary cards need at least 144×144 pixels; the image is ${width}×${height}.`,
      'warning'
    )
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

  checkCount(
    'canonical',
    canonical.map(link => link.href ?? '')
  )

  for (const key of singleValueKeys) checkCount(key, metaValues(parsed, key))

  if (metaValues(parsed, 'googlebot').some(blocksIndexing)) {
    report('googlebot-noindex', 'Indexing', 'Googlebot metadata blocks indexing of this page.')
  }

  if (parsed.invalidSchemas > 0) {
    report(
      'invalid-json-ld',
      'Structured data',
      `Found ${parsed.invalidSchemas} invalid JSON-LD block(s). Supply a JSON object or array.`
    )
  }

  for (const problem of new Set(parsed.schemaProblems)) {
    report('incomplete-json-ld', 'Structured data', `Search engines may ignore JSON-LD where ${problem}.`, 'warning')
  }

  qualityProblems(parsed, report)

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
