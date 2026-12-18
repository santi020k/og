import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { auditSite } from '../src/audit.js'
import { createRouteManifest } from '../src/route-manifest.js'
import { defineSite } from '../src/site.js'

const siteUrl = 'https://example.com'
const site = defineSite({ siteUrl })
let root: string
let directory: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'santi-og-audit-images-'))

  directory = path.join(root, 'dist')

  await mkdir(directory)
})

afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})

const writePage = async (image: string, twitter?: string, pathname = '/'): Promise<void> => {
  const head = site.html({
    description: `A complete test page with a social image for the route ${pathname}.`,
    image: { alt: 'Site preview', url: image },
    pathname,
    title: `Page ${pathname}`
  })

  const tags = twitter
    ? head.replace(/name="twitter:image" content="[^"]*"/u, `name="twitter:image" content="${twitter}"`)
    : head
  const folder = path.join(directory, pathname)

  await mkdir(folder, { recursive: true })

  await writeFile(
    path.join(folder, 'index.html'),
    `<html lang="en"><head>${tags}</head><body><h1>Page</h1></body></html>`
  )
}

const card = (width = 1200, height = 630) => sharp({ create: { background: '#000', channels: 3, height, width } })

const routeManifest = (...pathnames: string[]) =>
  createRouteManifest(
    pathnames.map(pathname => ({ data: {}, output: 'card.png', route: { pathname } })),
    { routeManifest: { publicPath: '/' } }
  )

describe('built social images', () => {
  test('recognizes AVIF bytes and flags a mislabeled image', async () => {
    const bytes = await card().avif().toBuffer()

    await writeFile(path.join(directory, 'card.avif'), bytes)

    await writePage('/card.avif?v=1')

    expect((await auditSite({ directory, siteUrl })).errors).toBe(0)

    await writeFile(path.join(directory, 'card.avif'), await card().png().toBuffer())

    const result = await auditSite({ directory, siteUrl })

    expect(result.issues.find(item => item.code === 'image-metadata-type-mismatch')?.message).toContain('image/png')
  })

  test('reports unreadable files, missing files and directories without aborting later checks', async () => {
    await writeFile(path.join(directory, 'broken.png'), 'invalid bytes')

    await writePage('/broken.png')

    await writePage('/missing.png', undefined, '/missing/')

    await writePage('/missing/', undefined, '/other/')

    const result = await auditSite({ directory, requireUniqueImages: true, siteUrl })

    expect(result.issues.filter(item => item.severity === 'error').map(item => [item.route, item.code])).toEqual([
      ['/', 'invalid-image-file'],
      ['/missing/', 'missing-image-file'],
      ['/other/', 'invalid-image-file']
    ])
  })

  test('catches a truncated PNG with readable metadata on launch', async () => {
    const bytes = await card().png().toBuffer()

    await writeFile(path.join(directory, 'card.png'), bytes.subarray(0, Math.floor(bytes.length / 2)))

    await writePage('/card.png')

    const result = await auditSite({ directory, launch: true, siteUrl })

    expect(result.issues.map(item => item.code)).toContain('invalid-image-file')
  })

  test('does not follow a symlink outside the built site for either image', async () => {
    const assets = path.join(root, 'assets')

    await mkdir(assets)

    await card().png().toFile(path.join(assets, 'outside.png'))

    await symlink(path.join(assets, 'outside.png'), path.join(directory, 'card.png'))

    await symlink(assets, path.join(directory, 'assets'), 'dir')

    await writePage('/card.png', `${siteUrl}/assets/outside.png`)

    const result = await auditSite({ directory, launch: true, requireUniqueImages: true, siteUrl })

    expect(result.issues.map(item => item.code)).toEqual(
      expect.arrayContaining(['invalid-image-path', 'invalid-twitter-image-path'])
    )
  })

  test('checks distinct local X images only on launch and permits independent dimensions', async () => {
    await writePage('https://images.example/card.png', `${siteUrl}/square.png`)

    expect((await auditSite({ directory, siteUrl })).errors).toBe(0)

    const options = { directory, launch: true, siteUrl }

    const imageCodes = async (maxImageBytes = 100_000) => {
      const result = await auditSite({ ...options, maxImageBytes })

      return result.issues.map(item => item.code).filter(code => code.includes('image'))
    }

    expect(await imageCodes()).toEqual(['missing-twitter-image-file'])

    await writeFile(path.join(directory, 'square.png'), 'broken')

    expect(await imageCodes()).toEqual(['invalid-twitter-image-file'])

    await card(400, 400).png().toFile(path.join(directory, 'square.png'))

    expect(await imageCodes()).toEqual([])

    expect(await imageCodes(1)).toEqual(['twitter-image-too-large'])
  })

  test('reports one size finding per shared image per page and compares bytes across URLs', async () => {
    const bytes = await card().png().toBuffer()

    await writeFile(path.join(directory, 'card.png'), bytes)

    await writeFile(path.join(directory, 'copy.png'), bytes)

    await writePage('/card.png', `${siteUrl}/card.png?v=2`)

    await writePage('/copy.png', undefined, '/next/')

    const result = await auditSite({ directory, launch: true, maxImageBytes: 1, requireUniqueImages: true, siteUrl })

    expect(result.issues.filter(item => item.code.includes('image')).map(item => [item.route, item.code])).toEqual([
      ['/', 'image-too-large'],
      ['/next/', 'image-too-large'],
      ['/next/', 'duplicate-image']
    ])
  })

  test('finds missing local images and manifest mismatches without a site URL', async () => {
    const relative = async (image: string) => {
      await writePage(image)

      const file = path.join(directory, 'index.html')

      await writeFile(file, (await readFile(file, 'utf8')).replaceAll(`${siteUrl}${image}`, image))
    }

    const manifest = routeManifest('/')
    const codes = async () => (await auditSite({ directory, manifest })).issues.map(item => item.code)

    await writeFile(path.join(directory, 'card.png'), await card().png().toBuffer())

    await relative('/card.png')

    expect(await codes()).not.toContain('route-card-image-mismatch')

    expect(await codes()).not.toContain('missing-image-file')

    await relative('/missing.png')

    expect(await codes()).toEqual(expect.arrayContaining(['route-card-image-mismatch', 'missing-image-file']))

    await writePage('/card.png')

    expect(await codes()).not.toContain('route-card-image-mismatch')
  })

  test.each([siteUrl, undefined])('compares page-relative images with the manifest (site URL: %s)', async base => {
    await mkdir(path.join(directory, 'docs'))

    await writeFile(path.join(directory, 'docs/card.png'), await card().png().toBuffer())

    const manifest = createRouteManifest([{ data: {}, output: 'docs/card.png', route: { pathname: '/docs/' } }], {
      routeManifest: { publicPath: '/' }
    })

    const codes = async (url: string) => {
      await writePage('/placeholder.png', undefined, '/docs/')

      const file = path.join(directory, 'docs/index.html')

      await writeFile(file, (await readFile(file, 'utf8')).replaceAll(`${siteUrl}/placeholder.png`, url))

      const { issues } = await auditSite({ directory, manifest, ...(base ? { siteUrl: base } : {}) })

      return issues.map(item => item.code)
    }

    expect(await codes('card.png')).not.toContain('route-card-image-mismatch')

    expect(await codes('/card.png')).toContain('route-card-image-mismatch')
  })

  test('checks noindex cards without comparing them to public pages', async () => {
    await writeFile(path.join(directory, 'card.png'), await card().png().toBuffer())

    await writePage('/card.png')

    await writePage('/card.png', undefined, '/private/')

    const file = path.join(directory, 'private/index.html')

    const audit = async () =>
      (
        await auditSite({
          allowNoindexCards: true,
          directory,
          manifest: routeManifest('/', '/private/'),
          requireUniqueImages: true,
          siteUrl
        })
      ).issues.map(item => item.code)

    expect(await audit()).toContain('duplicate-image')

    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace('<head>', '<head><meta name="robots" content="noindex">')
    )

    expect(await audit()).not.toContain('duplicate-image')
  })

  test('resolves page-relative images and skips external ones without a site URL', async () => {
    const image = await card().png().toBuffer()

    const codes = async (url: string) => {
      await writePage('/placeholder.png', undefined, '/docs/')

      const file = path.join(directory, 'docs/index.html')

      await writeFile(file, (await readFile(file, 'utf8')).replaceAll(`${siteUrl}/placeholder.png`, url))

      return (await auditSite({ directory })).issues.map(item => item.code)
    }

    expect(await codes('card.png')).toContain('missing-image-file')

    await writeFile(path.join(directory, 'docs/card.png'), image)

    expect(await codes('card.png')).not.toContain('missing-image-file')

    expect(await codes('https://images.example/card.png')).not.toContain('missing-image-file')

    // The canonical shows that this absolute URL belongs to the audited site.
    expect(await codes(`${siteUrl}/missing.png`)).toContain('missing-image-file')

    // Without either, nothing shows whether an absolute URL is local.
    const withoutCanonical = async (url: string) => {
      await codes(url)

      const file = path.join(directory, 'docs/index.html')

      await writeFile(file, (await readFile(file, 'utf8')).replace(/<link rel="canonical"[^>]*>/u, ''))

      return (await auditSite({ directory })).issues.map(item => item.code)
    }

    expect(await withoutCanonical('https://images.example/card.png')).not.toContain('missing-image-file')

    expect(await withoutCanonical('missing.png')).toEqual(
      expect.arrayContaining(['missing-canonical', 'missing-image-file'])
    )
  })
})
