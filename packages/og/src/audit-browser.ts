import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'

import type { AuditedPage, AuditIssue, AuditSeverity, AuditSiteRuleContext } from './audit.js'
import { localBase } from './audit-images.js'
import type { BrowserMetadata } from './browser-metadata.js'
import type { SiteIcon } from './browser-tags.js'
import { isCssColor } from './css-color.js'
import { iconSizeProblem, readIcoSizes } from './icon-files.js'
import { resolveInside } from './paths.js'
import { parseWebManifest, webManifestIcons, webManifestProblems } from './web-manifest.js'

export interface BrowserMetadataAuditRuleOptions {
  /** Report pages without an apple-touch-icon. Defaults to true. */
  requireAppleIcon?: boolean
  /** Report pages without an icon link when the build has no favicon.ico. Defaults to true. */
  requireFavicon?: boolean
  /** Require a manifest with the name, start URL, display mode and icons needed to install the site. Defaults to false. */
  requireInstallable?: boolean
  /** Report pages without a web app manifest. Defaults to false. */
  requireManifest?: boolean
  /** Report pages without a theme-color. Defaults to true. */
  requireThemeColor?: boolean
  /** Severity for missing tags, invalid colors and wrong icon sizes. Broken links are always errors. Defaults to warning. */
  severity?: AuditSeverity
}

type FileProblem = 'invalid-path' | 'missing'

type Report = (code: string, message: string, severity?: AuditSeverity) => void

interface IconFile {
  /** Pixel sizes in the file. Omitted for vector images. */
  sizes?: readonly string[]
}

const findFile = async (directory: string, url: URL): Promise<FileProblem | { file: string }> => {
  try {
    const requested = resolveInside(directory, decodeURIComponent(url.pathname).replace(/^\/+/, ''), 'site file')
    // A path inside the build can still be a symlink to a file outside it.
    const file = resolveInside(await realpath(directory), await realpath(requested), 'site file')

    return (await stat(file)).isFile() ? { file } : 'missing'
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return 'missing'

    return 'invalid-path'
  }
}

const readIcon = async (file: string): Promise<IconFile | 'invalid-file'> => {
  try {
    const bytes = await readFile(file)
    const sizes = readIcoSizes(bytes)

    if (sizes) return { sizes }

    const image = await sharp(bytes).metadata()

    return image.format === 'svg' ? {} : { sizes: [`${image.width}x${image.height}`] }
  } catch {
    return 'invalid-file'
  }
}

/** Check the files behind icon and manifest links, reading each one only once. */
const createFileChecks = (
  context: AuditSiteRuleContext,
  severity: AuditSeverity,
  requireInstallable: boolean
) => {
  const icons = new Map<string, Promise<FileProblem | IconFile | 'invalid-file'>>()
  const manifests = new Map<string, Promise<AuditIssue[]>>()
  const origin = context.siteUrl?.origin ?? localBase

  const loadIcon = async (url: URL): Promise<FileProblem | IconFile | 'invalid-file'> => {
    const found = await findFile(context.directory, url)

    return typeof found === 'string' ? found : readIcon(found.file)
  }

  const checkIcon = async (
    { href, sizes }: SiteIcon,
    base: string,
    label: string,
    report: Report
  ): Promise<void> => {
    const url = URL.parse(href, base)

    if (!url) {
      report('invalid-icon-url', `${label} has an invalid URL: ${href}`, 'error')

      return
    }

    // Data URLs and files on another host have nothing to check in the build.
    if (url.origin !== origin) return

    const pending = icons.get(url.pathname) ?? loadIcon(url)

    icons.set(url.pathname, pending)

    const icon = await pending

    if (icon === 'missing') {
      report('missing-icon-file', `${label} has no built file: ${url.pathname}`, 'error')
    } else if (icon === 'invalid-path') {
      report('invalid-icon-path', `${label} must resolve inside the built site: ${url.pathname}`, 'error')
    } else if (icon === 'invalid-file') {
      report('invalid-icon-file', `${label} is not a readable image: ${url.pathname}`, 'error')
    } else if (icon.sizes) {
      const problem = iconSizeProblem(sizes, icon.sizes)

      if (problem) report('icon-size-mismatch', `${label} ${url.pathname} ${problem}.`)
    }
  }

  const readManifest = async (url: URL): Promise<AuditIssue[]> => {
    const issues: AuditIssue[] = []
    const found = await findFile(context.directory, url)
    const file = typeof found === 'string' ? path.join(context.directory, url.pathname) : found.file

    const report: Report = (code, message, level = severity) => {
      issues.push({ code, file, message, route: '/', severity: level })
    }

    if (typeof found === 'string') {
      report('missing-web-manifest-file', `The web app manifest has no built file: ${url.pathname}`, 'error')

      return issues
    }

    const manifest = parseWebManifest(await readFile(file, 'utf8'))

    if (!manifest) {
      report('invalid-web-manifest', 'The web app manifest must contain a JSON object.', 'error')

      return issues
    }

    for (const problem of webManifestProblems(manifest, { requireInstallable })) {
      report(problem.code, problem.message, problem.error ? 'error' : severity)
    }

    for (const icon of webManifestIcons(manifest)) {
      if (icon) await checkIcon(icon, url.href, 'Web app manifest icon', report)
    }

    return issues
  }

  /** Problems belong to the shared file, so they are reported once instead of on every page. */
  const checkManifest = async (href: string, base: string, report: Report): Promise<AuditIssue[]> => {
    const url = URL.parse(href, base)

    if (!url) {
      report('invalid-web-manifest-url', `The web app manifest has an invalid URL: ${href}`, 'error')

      return []
    }

    if (url.origin !== origin || manifests.has(url.pathname)) return []

    const pending = readManifest(url)

    manifests.set(url.pathname, pending)

    return pending
  }

  return { checkIcon, checkManifest }
}

const missingTags = (
  browser: BrowserMetadata,
  hasDefaultIcon: boolean,
  options: BrowserMetadataAuditRuleOptions
): (readonly [code: string, message: string])[] => {
  const missing: (readonly [code: string, message: string])[] = []

  if (!browser.charset) missing.push(['missing-charset', 'Missing character encoding. Add <meta charset="utf-8">.'])

  if (!browser.viewport) missing.push(['missing-viewport', 'Missing viewport metadata for mobile screens.'])

  // Browsers request /favicon.ico when a page has no icon link.
  if ((options.requireFavicon ?? true) && !browser.icons.length && !hasDefaultIcon) {
    missing.push(['missing-favicon', 'Missing icon link, and the build has no favicon.ico.'])
  }

  if ((options.requireAppleIcon ?? true) && !browser.appleIcons.length) {
    missing.push(['missing-apple-touch-icon', 'Missing apple-touch-icon link for iOS home screens.'])
  }

  if ((options.requireThemeColor ?? true) && !browser.themeColors.length) {
    missing.push(['missing-theme-color', 'Missing theme-color metadata.'])
  }

  if ((options.requireManifest ?? options.requireInstallable) && !browser.manifest) {
    missing.push(['missing-web-manifest', 'Missing web app manifest link.'])
  }

  return missing
}

const auditPage = async (
  page: AuditedPage,
  browser: BrowserMetadata,
  context: AuditSiteRuleContext,
  files: ReturnType<typeof createFileChecks>,
  report: Report
): Promise<AuditIssue[]> => {
  const pageUrl = URL.parse(page.route, context.siteUrl?.href ?? localBase)?.href ?? localBase
  const base = (browser.base && URL.parse(browser.base, pageUrl)?.href) || pageUrl

  for (const color of browser.themeColors) {
    if (!isCssColor(color)) report('invalid-theme-color', `theme-color is not a CSS color: ${color}`)
  }

  for (const icon of browser.icons) await files.checkIcon(icon, base, 'Icon link', report)

  for (const icon of browser.appleIcons) await files.checkIcon(icon, base, 'Apple touch icon', report)

  return browser.manifest ? files.checkManifest(browser.manifest, base, report) : []
}

/** Check icons, the web app manifest and browser head tags on every indexable page. */
export const auditBrowserMetadata = async (
  context: AuditSiteRuleContext,
  options: BrowserMetadataAuditRuleOptions
): Promise<AuditIssue[]> => {
  const issues: AuditIssue[] = []
  const severity = options.severity ?? 'warning'
  const files = createFileChecks(context, severity, options.requireInstallable ?? false)
  const defaultIcon = await findFile(context.directory, new URL('/favicon.ico', localBase))

  for (const page of context.pages) {
    // Rules can also receive pages that were built by hand without browser metadata.
    if (!page.indexable || !page.browser) continue

    const report: Report = (code, message, level = severity) => {
      issues.push({ code, file: page.file, message, route: page.route, severity: level })
    }

    for (const [code, message] of missingTags(page.browser, typeof defaultIcon !== 'string', options)) report(code, message)

    issues.push(...await auditPage(page, page.browser, context, files, report))
  }

  return issues
}
