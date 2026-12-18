import type { SiteIcon } from './browser-tags.js'
import { isCssColor } from './css-color.js'
import { isRecord } from './records.js'

export type WebManifest = Readonly<Record<string, unknown>>

interface ManifestIcon extends SiteIcon {
  purpose?: string
}

/** Parse a web app manifest. Invalid JSON and values other than an object return undefined. */
export const parseWebManifest = (source: string): WebManifest | undefined => {
  try {
    // Editors on Windows can save JSON with a byte-order mark, which browsers ignore and JSON.parse rejects.
    const manifest: unknown = JSON.parse(source.replace(/^\uFEFF/u, ''))

    return isRecord(manifest) ? manifest : undefined
  } catch {
    return undefined
  }
}

/** List manifest icons in order, with undefined in place of entries that have no src. */
export const webManifestIcons = (manifest: WebManifest): (ManifestIcon | undefined)[] => {
  const entries: unknown[] = Array.isArray(manifest.icons) ? manifest.icons : []

  return entries.map(entry =>
    isRecord(entry) && typeof entry.src === 'string' && entry.src.trim()
      ? {
          href: entry.src,
          ...(typeof entry.purpose === 'string' ? { purpose: entry.purpose } : {}),
          ...(typeof entry.sizes === 'string' ? { sizes: entry.sizes } : {}),
          ...(typeof entry.type === 'string' ? { type: entry.type } : {})
        }
      : undefined
  )
}

const isText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0

/** List what a manifest lacks before browsers offer to install the site. */
export const installabilityGaps = (manifest: WebManifest): string[] => {
  const gaps: string[] = []

  const sizes = webManifestIcons(manifest)
    .filter(icon => icon && (!icon.purpose || icon.purpose.toLowerCase().split(/\s+/u).includes('any')))
    .flatMap(icon => icon?.sizes?.toLowerCase().split(/\s+/u) ?? [])

  if (!isText(manifest.name) && !isText(manifest.short_name)) gaps.push('a name')

  if (!isText(manifest.start_url)) gaps.push('a start_url')

  if (!['fullscreen', 'minimal-ui', 'standalone'].includes(String(manifest.display))) {
    gaps.push('a display mode of standalone, fullscreen or minimal-ui')
  }

  for (const size of ['192x192', '512x512']) {
    if (!sizes.includes(size) && !sizes.includes('any')) gaps.push(`a ${size} icon`)
  }

  return gaps
}

export interface WebManifestProblem {
  code: 'invalid-web-manifest' | 'invalid-web-manifest-color' | 'web-manifest-not-installable'
  message: string
  /** The manifest is broken, rather than only short of a recommendation. */
  error: boolean
}

/** Check the contents of a manifest. The build audit and inspect share these checks. */
export const webManifestProblems = (
  manifest: WebManifest,
  { requireInstallable = false }: { requireInstallable?: boolean | undefined } = {}
): WebManifestProblem[] => {
  const problems: WebManifestProblem[] = []

  for (const field of ['theme_color', 'background_color']) {
    const color = manifest[field]

    if (color !== undefined && (typeof color !== 'string' || !isCssColor(color))) {
      problems.push({
        code: 'invalid-web-manifest-color',
        error: false,
        message: `The web app manifest ${field} is not a CSS color: ${JSON.stringify(color)}`
      })
    }
  }

  const gaps = requireInstallable ? installabilityGaps(manifest) : []

  if (gaps.length) {
    problems.push({
      code: 'web-manifest-not-installable',
      error: false,
      message: `The web app manifest needs ${gaps.join(', ')}.`
    })
  }

  if (webManifestIcons(manifest).includes(undefined)) {
    problems.push({ code: 'invalid-web-manifest', error: true, message: 'Every web app manifest icon needs a src.' })
  }

  return problems
}
