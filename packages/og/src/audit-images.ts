import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { finished } from 'node:stream/promises'

import sharp from 'sharp'

import type { AuditedPage, AuditIssue, SiteAuditOptions } from './audit.js'
import { resolveInside } from './paths.js'

/** Resolve site-relative URLs when the audit has no site URL. */
export const localBase = 'https://audit.invalid'

type Meta = (key: string) => string | undefined

interface ImageDetails {
  bytes: number
  digest?: string
  height: number
  type: string
  width: number
}

type ImageResult = ImageDetails | 'invalid-file' | 'invalid-path' | 'missing'

const fileDigest = async (file: string): Promise<string> => {
  const hash = createHash('sha256')
  const stream = createReadStream(file)

  stream.on('data', chunk => {
    hash.update(chunk)
  })

  await finished(stream)

  return hash.digest('hex')
}

const inspectFile = async (file: string, directory: string, options: SiteAuditOptions): Promise<ImageResult> => {
  let target: string

  try {
    // A path inside the build can still be a symlink to a file outside it.
    target = resolveInside(await realpath(directory), await realpath(file), 'social image')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return 'missing'

    return 'invalid-path'
  }

  try {
    const stats = await stat(target)

    if (!stats.isFile()) return 'invalid-file'

    const image = sharp(target)
    const details = await image.metadata()

    // Truncated PNG and JPEG files can still have fully readable headers.
    if (options.launch) await image.resize(1, 1, { fit: 'fill' }).raw().toBuffer()

    return {
      bytes: stats.size,
      ...(options.requireUniqueImages ? { digest: await fileDigest(target) } : {}),
      height: details.height,
      type: details.mediaType ?? `image/${details.format}`,
      width: details.width
    }
  } catch {
    return 'invalid-file'
  }
}

/** Reuse file metadata across routes, but validate each page's own declarations. */
export const createImageAuditor = (directory: string, siteUrl: URL | undefined, options: SiteAuditOptions) => {
  const files = new Map<string, ImageResult>()
  const routesByDigest = new Map<string, string>()
  const expectedWidth = options.expectedWidth ?? 1200
  const expectedHeight = options.expectedHeight ?? 630

  return async (page: AuditedPage, meta: Meta): Promise<AuditIssue[]> => {
    const issues: AuditIssue[] = []

    const report = (code: string, message: string): void => {
      issues.push({ code, file: page.file, message, route: page.route, severity: 'error' })
    }

    const pageUrl = URL.parse(page.route, siteUrl?.href ?? localBase)?.href
    // Without a site URL, the canonical still tells the site's own absolute URLs from external ones.
    const siteOrigin = siteUrl?.origin ?? URL.parse(page.canonical ?? '')?.origin
    let primaryFile: string | undefined

    for (const tag of ['og:image', 'twitter:image']) {
      const primary = tag === 'og:image'
      const source = primary ? page.image : options.launch && page.twitterImage

      if (!source || (!primary && source === page.image)) continue

      const url = URL.parse(source, pageUrl)

      if (!url || (url.origin !== localBase && siteOrigin && url.origin !== siteOrigin)) continue

      const code = primary ? 'image' : 'twitter-image'
      let file: string

      try {
        file = resolveInside(directory, decodeURIComponent(url.pathname).replace(/^\/+/, ''), 'social image')
      } catch {
        report(`invalid-${code}-path`, `${tag} must resolve inside the built site.`)

        continue
      }

      if (file === primaryFile) continue

      if (primary) primaryFile = file

      const image = files.get(file) ?? await inspectFile(file, directory, options)

      files.set(file, image)

      if (image === 'missing') {
        report(`missing-${code}-file`, `${tag} does not exist: ${file}`)

        continue
      }

      if (image === 'invalid-path') {
        report(`invalid-${code}-path`, `${tag} must resolve inside the built site.`)

        continue
      }

      if (image === 'invalid-file') {
        report(`invalid-${code}-file`, `${tag} is not a readable image: ${file}`)

        continue
      }

      if (options.maxImageBytes !== undefined && image.bytes > options.maxImageBytes) {
        report(`${code}-too-large`, `${tag} is ${image.bytes} bytes, above the ${options.maxImageBytes} byte limit.`)
      }

      if (!primary) continue

      const declaredWidth = Number(meta('og:image:width'))
      const declaredHeight = Number(meta('og:image:height'))
      const declaredType = meta('og:image:type')

      if (image.width !== expectedWidth || image.height !== expectedHeight) {
        report(
          'invalid-image-dimensions',
          `Social image is ${image.width}x${image.height}, expected ${expectedWidth}x${expectedHeight}.`
        )
      }

      if (declaredWidth !== image.width || declaredHeight !== image.height) {
        report(
          'image-metadata-dimensions-mismatch',
          `Declared image dimensions ${declaredWidth}x${declaredHeight} do not match ${image.width}x${image.height}.`
        )
      }

      if (declaredType && declaredType !== image.type) {
        report('image-metadata-type-mismatch', `Declared image type ${declaredType} does not match ${image.type}.`)
      }

      // Cards on noindex pages are checked, but they do not compete with public pages.
      if (image.digest && page.indexable) {
        const route = routesByDigest.get(image.digest)

        if (route) report('duplicate-image', `Social image duplicates ${route}.`)
        else routesByDigest.set(image.digest, page.route)
      }
    }

    return issues
  }
}
