import { type BrowserMetadata, browserMetadata } from './browser-metadata.js'
import type { SiteIcon } from './browser-tags.js'
import { isCssColor } from './css-color.js'
import { blocksIndexing, canonicals, meta, parseHtml, recordWithPrefix, robotsContent } from './html.js'
import { iconSizeProblem, readIcoSizes } from './icon-files.js'
import { imageDimensions } from './image-dimensions.js'
import { fetchWithRedirects, normalizeInputUrl, readLimited, resolveUrl } from './inspect-fetch.js'
import {
  check,
  type InspectedImage,
  type InspectedMetadata,
  type InspectionCheck,
  type InspectionStatus,
  type InspectUrlOptions,
  scoreInspectionChecks,
  type UrlInspection
} from './inspect-types.js'
import { characterCount, metadataProblems } from './metadata-checks.js'
import { parseWebManifest, webManifestIcons, webManifestProblems } from './web-manifest.js'

const requiredCheck = (value: string | undefined, code: string, label: string): InspectionCheck =>
  value ? check('pass', code, label, `${label} is present.`) : check('error', code, label, `${label} is missing.`)

const recommendedCheck = (present: boolean, code: string, label: string): InspectionCheck =>
  present ? check('pass', code, label, `${label} is present.`) : check('warning', code, label, `${label} is missing.`)

const themeColorCheck = (colors: readonly string[]): InspectionCheck => {
  const invalid = colors.find(color => !isCssColor(color))

  return invalid === undefined
    ? recommendedCheck(colors.length > 0, 'theme-color', 'Theme color')
    : check('warning', 'theme-color', 'Theme color', `"${invalid}" is not a CSS color.`)
}

const browserChecks = ({ appleIcons, charset, icons, themeColors, viewport }: BrowserMetadata): InspectionCheck[] => [
  recommendedCheck(Boolean(charset), 'charset', 'Character encoding'),
  recommendedCheck(Boolean(viewport), 'viewport', 'Viewport'),
  recommendedCheck(icons.length > 0, 'favicon', 'Favicon link'),
  recommendedCheck(appleIcons.length > 0, 'apple-touch-icon', 'Apple touch icon'),
  themeColorCheck(themeColors)
]

const metadataChecks = (metadata: InspectedMetadata, finalUrl: string): InspectionCheck[] => {
  const checks = [
    requiredCheck(metadata.title, 'title', 'Title'),
    requiredCheck(metadata.description, 'description', 'Meta description'),
    requiredCheck(metadata.robots, 'robots', 'Robots metadata'),
    requiredCheck(metadata.language, 'html-language', 'HTML language'),
    requiredCheck(metadata.canonical, 'canonical', 'Canonical URL'),
    requiredCheck(metadata.openGraph['og:type'], 'og-type', 'og:type'),
    requiredCheck(metadata.openGraph['og:title'], 'og-title', 'og:title'),
    requiredCheck(metadata.openGraph['og:description'], 'og-description', 'og:description'),
    requiredCheck(metadata.openGraph['og:url'], 'og-url', 'og:url'),
    requiredCheck(metadata.openGraph['og:image'], 'og-image', 'og:image'),
    requiredCheck(metadata.openGraph['og:image:width'], 'og-image-width', 'og:image:width'),
    requiredCheck(metadata.openGraph['og:image:height'], 'og-image-height', 'og:image:height'),
    requiredCheck(metadata.openGraph['og:image:alt'], 'og-image-alt', 'og:image:alt'),
    requiredCheck(metadata.twitter['twitter:card'], 'twitter-card', 'twitter:card'),
    requiredCheck(metadata.twitter['twitter:url'], 'twitter-url', 'twitter:url'),
    requiredCheck(metadata.twitter['twitter:title'], 'twitter-title', 'twitter:title'),
    requiredCheck(metadata.twitter['twitter:description'], 'twitter-description', 'twitter:description'),
    requiredCheck(metadata.twitter['twitter:image'], 'twitter-image', 'twitter:image'),
    requiredCheck(metadata.twitter['twitter:image:alt'], 'twitter-image-alt', 'twitter:image:alt')
  ]

  checks.push(
    metadata.h1Count === 1
      ? check('pass', 'h1-count', 'Primary heading', 'The page has exactly one h1.')
      : check('error', 'h1-count', 'Primary heading', `Expected one h1; found ${metadata.h1Count}.`)
  )

  checks.push(
    metadata.schemaTypes.length > 0
      ? check('pass', 'json-ld', 'Structured data', `Found ${metadata.schemaTypes.join(', ')}.`)
      : check('warning', 'json-ld', 'Structured data', 'No valid JSON-LD schema was found.')
  )

  if (metadata.title) {
    const length = characterCount(metadata.title)

    checks.push(
      length <= 60
        ? check('pass', 'title-length', 'Title length', `${length} characters.`)
        : check('warning', 'title-length', 'Title length', `${length} characters; aim for 60 or fewer.`)
    )
  }

  if (metadata.description) {
    const length = characterCount(metadata.description)

    checks.push(
      length >= 50 && length <= 160
        ? check('pass', 'description-length', 'Description length', `${length} characters.`)
        : check('warning', 'description-length', 'Description length', `${length} characters; aim for 50–160.`)
    )
  }

  if (metadata.canonical) {
    const canonical = resolveUrl(metadata.canonical, finalUrl)

    checks.push(
      canonical
        ? check(
            canonical === finalUrl ? 'pass' : 'warning',
            'canonical-match',
            'Canonical target',
            canonical === finalUrl ? 'The canonical matches the final URL.' : `The canonical resolves to ${canonical}.`
          )
        : check('error', 'canonical-match', 'Canonical target', 'The canonical URL is invalid.')
    )
  }

  return checks
}

/** Parse one HTML document into portable metadata suitable for audits and interactive tools. */
export const inspectHtml = (
  html: string,
  finalUrl: string
): Omit<
  UrlInspection,
  'elapsedMilliseconds' | 'image' | 'redirects' | 'requestedUrl' | 'responseStatus' | 'score' | 'summary'
> => {
  const parsed = parseHtml(html)
  const canonical = canonicals(parsed)[0]?.href
  const title = parsed.titles[0]
  const description = meta(parsed, 'description')
  const robots = robotsContent(parsed)
  const openGraph = recordWithPrefix(parsed, 'og:')
  const twitter = recordWithPrefix(parsed, 'twitter:')

  const metadata: InspectedMetadata = {
    browser: browserMetadata(parsed),
    ...(canonical ? { canonical } : {}),
    ...(description ? { description } : {}),
    h1Count: parsed.h1Count,
    ...(parsed.language ? { language: parsed.language } : {}),
    openGraph,
    ...(robots ? { robots } : {}),
    schemaTypes: parsed.schemaTypes,
    ...(title ? { title } : {}),
    twitter
  }

  const checks = [...metadataChecks(metadata, finalUrl), ...browserChecks(metadata.browser)]

  for (const { code, label, message, severity } of metadataProblems(parsed, 'inspect', finalUrl)) {
    checks.push(check(severity, code, label, message))
  }

  if (blocksIndexing(robots)) {
    checks.push(check('error', 'noindex', 'Indexing', 'Robots metadata blocks indexing of this page.'))
  }

  return { checks, finalUrl, metadata }
}

const valuedDirectives = new Set(['max-image-preview', 'max-snippet', 'max-video-preview', 'unavailable_after'])

/** A crawler name applies to every directive after it, until another name replaces it. */
const headerBlocksIndexing = (header: string): boolean => {
  let agent = '*'

  for (const part of header.split(',')) {
    const [, name = '', rest = ''] = /^\s*([^\s:]+)\s*:(.*)$/su.exec(part) ?? []
    const scoped = name && !valuedDirectives.has(name.toLowerCase())

    if (scoped) agent = name.toLowerCase()

    const directive = (scoped ? rest : part).trim().toLowerCase()

    if ((agent === '*' || agent === 'googlebot') && (directive === 'noindex' || directive === 'none')) return true
  }

  return false
}

const inspectImage = async (
  imageUrl: string,
  baseUrl: string,
  options: Required<Pick<InspectUrlOptions, 'fetcher' | 'maxImageBytes' | 'maxRedirects'>> &
    Pick<InspectUrlOptions, 'authorizeUrl'>,
  signal: AbortSignal
): Promise<{ checks: InspectionCheck[]; image: InspectedImage }> => {
  const resolved = new URL(imageUrl, baseUrl)

  const { response, url } = await fetchWithRedirects(
    resolved,
    options,
    signal,
    'image/avif,image/webp,image/png,image/jpeg,image/svg+xml,image/*;q=0.8,*/*;q=0.1'
  )

  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  const image: InspectedImage = {
    ...(contentType ? { contentType } : {}),
    status: response.status,
    url: url.href
  }

  const checks: InspectionCheck[] = []

  if (!response.ok) {
    checks.push(check('error', 'image-response', 'Social image response', `Image returned HTTP ${response.status}.`))

    return { checks, image }
  }

  checks.push(check('pass', 'image-response', 'Social image response', `Image returned HTTP ${response.status}.`))

  if (!contentType?.startsWith('image/')) {
    checks.push(
      check(
        'error',
        'image-content-type',
        'Image content type',
        contentType ? `Expected an image; received ${contentType}.` : 'The response has no image content type.'
      )
    )

    return { checks, image }
  }

  checks.push(check('pass', 'image-content-type', 'Image content type', contentType))

  const bytes = await readLimited(response, options.maxImageBytes)
  const dimensions = imageDimensions(bytes, contentType)
  const complete = { ...image, bytes: bytes.byteLength, ...dimensions }

  checks.push(
    dimensions?.width === 1200 && dimensions.height === 630
      ? check('pass', 'image-dimensions', 'Image dimensions', 'The social image is 1200 × 630.')
      : check(
          'warning',
          'image-dimensions',
          'Image dimensions',
          dimensions
            ? `The image is ${dimensions.width} × ${dimensions.height}; 1200 × 630 is recommended.`
            : 'The image dimensions could not be determined.'
        )
  )

  checks.push(
    bytes.byteLength <= 1_000_000
      ? check('pass', 'image-size', 'Image file size', `${bytes.byteLength.toLocaleString('en-US')} bytes.`)
      : check(
          'warning',
          'image-size',
          'Image file size',
          `${bytes.byteLength.toLocaleString('en-US')} bytes; aim for 1 MB or less.`
        )
  )

  return { checks, image: complete }
}

type BrowserFetchOptions = Required<Pick<InspectUrlOptions, 'fetcher' | 'maxImageBytes' | 'maxRedirects'>> &
  Pick<InspectUrlOptions, 'authorizeUrl'>

/** Bound the extra requests that one page can cause. */
const maxInspectedIcons = 10
const maxManifestBytes = 500_000

const iconProblem = async (
  icon: SiteIcon,
  options: BrowserFetchOptions,
  signal: AbortSignal
): Promise<InspectionCheck | undefined> => {
  const report = (message: string, status: InspectionStatus = 'error'): InspectionCheck =>
    check(status, 'icon-file', 'Icon file', `${icon.href} ${message}`)

  try {
    const { response } = await fetchWithRedirects(new URL(icon.href), options, signal, 'image/*,*/*;q=0.1')

    if (!response.ok) return report(`returned HTTP ${response.status}.`)

    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? ''
    const bytes = await readLimited(response, options.maxImageBytes)
    const icoSizes = readIcoSizes(bytes)
    const dimensions = imageDimensions(bytes, contentType)

    // Some hosts serve ICO files as plain bytes, and browsers still accept them.
    if (!contentType.startsWith('image/') && !icoSizes && !dimensions) {
      return report(`returned ${contentType || 'no content type'} instead of an image.`)
    }

    if (contentType.includes('svg') || (!icoSizes && !dimensions)) return undefined

    const sizes = icoSizes ?? [`${dimensions?.width ?? 0}x${dimensions?.height ?? 0}`]
    const mismatch = iconSizeProblem(icon.sizes, sizes)

    return mismatch ? report(`${mismatch}.`, 'warning') : undefined
  } catch (error) {
    if (signal.aborted) return report('could not be checked before the time limit.', 'warning')

    return report(`could not be loaded: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Keep icons that need a request. Data URLs already contain their image. */
const resolveIcons = (icons: readonly SiteIcon[], base: string): SiteIcon[] =>
  icons.flatMap(icon => {
    const href = resolveUrl(icon.href, base)

    return href?.startsWith('data:') ? [] : [{ ...icon, href: href ?? icon.href }]
  })

const inspectManifest = async (
  url: string,
  options: BrowserFetchOptions,
  signal: AbortSignal
): Promise<{ check: InspectionCheck; icons: SiteIcon[] }> => {
  const report = (status: InspectionStatus, message: string, icons: SiteIcon[] = []) => ({
    check: check(status, 'web-manifest', 'Web app manifest', message),
    icons
  })

  try {
    const result = await fetchWithRedirects(new URL(url), options, signal, 'application/manifest+json,application/json')

    if (!result.response.ok) return report('error', `The manifest returned HTTP ${result.response.status}.`)

    const manifest = parseWebManifest(new TextDecoder().decode(await readLimited(result.response, maxManifestBytes)))

    if (!manifest) return report('error', 'The manifest is not a JSON object.')

    const icons = resolveIcons(
      webManifestIcons(manifest).flatMap(icon => icon ?? []),
      result.url.href
    )
    const problems = webManifestProblems(manifest)

    if (problems.length === 0) return report('pass', 'The manifest is readable.', icons)

    return report(
      problems.some(problem => problem.error) ? 'error' : 'warning',
      problems.map(({ message }) => message).join(' '),
      icons
    )
  } catch (error) {
    if (signal.aborted) return report('warning', 'The manifest could not be checked before the time limit.')

    return report('error', error instanceof Error ? error.message : String(error))
  }
}

/** Download linked icons and the manifest, because a tag can point to a missing file or an HTML error page. */
const inspectBrowserFiles = async (
  browser: BrowserMetadata,
  pageUrl: string,
  options: BrowserFetchOptions,
  signal: AbortSignal
): Promise<{ checks: InspectionCheck[]; usesDefaultIcon: boolean }> => {
  const base = resolveUrl(browser.base, pageUrl) ?? pageUrl
  const manifestUrl = resolveUrl(browser.manifest, base)

  const manifest =
    manifestUrl && !manifestUrl.startsWith('data:') ? await inspectManifest(manifestUrl, options, signal) : undefined

  const linked = new Map(
    [...resolveIcons([...browser.icons, ...browser.appleIcons], base), ...(manifest?.icons ?? [])].map(icon => [
      `${icon.href} ${icon.sizes ?? ''}`,
      icon
    ])
  )

  const icons = [...linked.values()].slice(0, maxInspectedIcons)
  const results = await Promise.all(icons.map(icon => iconProblem(icon, options, signal)))
  const problems = results.flatMap(item => item ?? [])

  // Browsers request /favicon.ico when a page has no icon link.
  const usesDefaultIcon =
    browser.icons.length === 0 && !(await iconProblem({ href: new URL('/favicon.ico', pageUrl).href }, options, signal))

  const checks = manifest ? [manifest.check] : []

  if (problems.length) checks.push(...problems)
  else if (icons.length) checks.push(check('pass', 'icon-file', 'Icon files', `Loaded ${icons.length} icon file(s).`))

  return { checks, usesDefaultIcon }
}

/** Fetch and inspect one public or localhost page without requiring a framework integration. */
export const inspectUrl = async (input: string | URL, options: InspectUrlOptions = {}): Promise<UrlInspection> => {
  const started = performance.now()
  const requestedUrl = normalizeInputUrl(input)
  const controller = new AbortController()

  const timeout = setTimeout(() => {
    controller.abort()
  }, options.timeoutMilliseconds ?? 10_000)

  const fetchOptions = {
    ...(options.authorizeUrl ? { authorizeUrl: options.authorizeUrl } : {}),
    fetcher: options.fetcher ?? ((resource, init) => fetch(resource, init)),
    maxHtmlBytes: options.maxHtmlBytes ?? 1_000_000,
    maxImageBytes: options.maxImageBytes ?? 8_000_000,
    maxRedirects: options.maxRedirects ?? 5
  }

  try {
    const { redirects, response, url } = await fetchWithRedirects(requestedUrl, fetchOptions, controller.signal)

    if (!response.ok) throw new Error(`${url.href} returned HTTP ${response.status}.`)

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''

    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      throw new Error(`${url.href} returned ${contentType || 'an unknown content type'}, not HTML.`)
    }

    const html = new TextDecoder().decode(await readLimited(response, fetchOptions.maxHtmlBytes))
    const inspected = inspectHtml(html, url.href)
    const imageUrl = inspected.metadata.openGraph['og:image'] ?? inspected.metadata.twitter['twitter:image']
    let image: InspectedImage | undefined

    // Browsers also accept the encoding from the response header.
    const checks = inspected.checks.map(item =>
      item.code === 'charset' && /;\s*charset=/u.test(contentType)
        ? recommendedCheck(true, item.code, item.label)
        : item
    )

    const robotsHeader = response.headers.get('x-robots-tag') ?? ''

    if (headerBlocksIndexing(robotsHeader)) {
      checks.push(check('error', 'x-robots-noindex', 'Indexing', 'The X-Robots-Tag response header blocks indexing.'))
    }

    if (imageUrl) {
      try {
        const imageResult = await inspectImage(imageUrl, url.href, fetchOptions, controller.signal)

        image = imageResult.image

        checks.push(...imageResult.checks)

        const declaredWidth = Number(inspected.metadata.openGraph['og:image:width'])
        const declaredHeight = Number(inspected.metadata.openGraph['og:image:height'])
        const declaredType = inspected.metadata.openGraph['og:image:type']

        if (image.width && image.height && Number.isFinite(declaredWidth) && Number.isFinite(declaredHeight)) {
          checks.push(
            image.width === declaredWidth && image.height === declaredHeight
              ? check(
                  'pass',
                  'image-declared-dimensions',
                  'Declared image dimensions',
                  'Declared and actual dimensions match.'
                )
              : check(
                  'error',
                  'image-declared-dimensions',
                  'Declared image dimensions',
                  `Metadata declares ${declaredWidth} × ${declaredHeight}, but the image is ${image.width} × ${image.height}.`
                )
          )
        }

        if (declaredType && image.contentType) {
          checks.push(
            declaredType === image.contentType
              ? check('pass', 'image-declared-type', 'Declared image type', 'Declared and actual content types match.')
              : check(
                  'error',
                  'image-declared-type',
                  'Declared image type',
                  `Metadata declares ${declaredType}, but the image returned ${image.contentType}.`
                )
          )
        }
      } catch (error) {
        checks.push(
          check('error', 'image-fetch', 'Social image fetch', error instanceof Error ? error.message : String(error))
        )
      }
    }

    const files = await inspectBrowserFiles(inspected.metadata.browser, url.href, fetchOptions, controller.signal)

    if (files.usesDefaultIcon) {
      const index = checks.findIndex(item => item.code === 'favicon')

      checks[index] = check('pass', 'favicon', 'Favicon', 'The site serves /favicon.ico.')
    }

    checks.push(...files.checks)

    const summary = {
      error: checks.filter(item => item.status === 'error').length,
      pass: checks.filter(item => item.status === 'pass').length,
      warning: checks.filter(item => item.status === 'warning').length
    }

    return {
      checks,
      elapsedMilliseconds: Math.round(performance.now() - started),
      finalUrl: url.href,
      ...(image ? { image } : {}),
      metadata: inspected.metadata,
      redirects,
      requestedUrl: requestedUrl.href,
      responseStatus: response.status,
      score: scoreInspectionChecks(checks),
      summary
    }
  } finally {
    clearTimeout(timeout)
  }
}
