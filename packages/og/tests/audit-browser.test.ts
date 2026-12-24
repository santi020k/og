import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { auditSite } from '../src/audit.js'
import { type BrowserMetadataAuditRuleOptions, createBrowserMetadataAuditRule } from '../src/audit-rules.js'

const siteUrl = 'https://example.com'
const required = '<meta charset="utf-8"><meta name="viewport" content="width=device-width">'

const complete = `${required}<meta name="theme-color" content="#000000">
  <link rel="apple-touch-icon" href="/apple.png">`

let root: string
let directory: string

const save = async (file: string, contents: Buffer | string) => {
  const target = path.join(directory, file)

  await mkdir(path.dirname(target), { recursive: true })

  await writeFile(target, contents)
}

const savePage = (tags: string, file = 'index.html') => save(file, `<html lang="en"><head>${tags}</head></html>`)

const png = (size: number) =>
  sharp({
    create: { background: '#000000', channels: 3, height: size, width: size }
  })
    .png()
    .toBuffer()

const ico = (image: Buffer, ...sizes: number[]) => {
  const header = Buffer.alloc(6 + sizes.length * 16)

  header.writeUInt16LE(1, 2)

  header.writeUInt16LE(sizes.length, 4)

  for (const [index, size] of sizes.entries()) {
    const entry = 6 + index * 16

    header.writeUInt8(size % 256, entry)

    header.writeUInt8(size % 256, entry + 1)

    header.writeUInt32LE(image.length, entry + 8)

    header.writeUInt32LE(header.length, entry + 12)
  }

  return Buffer.concat([header, image])
}

const audit = async (options?: BrowserMetadataAuditRuleOptions) => {
  const rule = createBrowserMetadataAuditRule(options)
  const { pages } = await auditSite({ directory, siteUrl })

  return rule({ directory, pages, siteUrl: new URL(siteUrl) })
}

const codes = async (options?: BrowserMetadataAuditRuleOptions) => (await audit(options)).map(item => item.code)

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'santi-og-browser-'))

  directory = path.join(root, 'dist')

  await save('apple.png', await png(180))
})

afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})

describe('browser metadata audits', () => {
  test('warns about missing tags and respects the configured requirements', async () => {
    await savePage('<title>Bare</title>')

    const issues = await audit()

    expect(issues.map(item => item.code)).toEqual([
      'missing-charset',
      'missing-viewport',
      'missing-favicon',
      'missing-apple-touch-icon',
      'missing-theme-color'
    ])

    expect(issues.every(item => item.severity === 'warning')).toBe(true)

    expect(
      await audit({
        requireAppleIcon: false,
        requireFavicon: false,
        requireManifest: true,
        requireThemeColor: false,
        severity: 'error'
      })
    ).toMatchObject([
      { code: 'missing-charset', severity: 'error' },
      { code: 'missing-viewport', severity: 'error' },
      { code: 'missing-web-manifest', severity: 'error' }
    ])
  })

  test('accepts the default favicon.ico, legacy charset and shortcut icons', async () => {
    await savePage(
      complete.replace('<meta charset="utf-8">', '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">')
    )

    await save('favicon.ico', ico(await png(32), 32))

    expect(await codes()).toEqual([])

    await savePage(`${complete}<link rel="shortcut icon" href="/missing.ico">`)

    expect(await codes()).toEqual(['missing-icon-file'])
  })

  test('skips redirects, noindex pages and icons outside the build', async () => {
    await savePage('<meta name="robots" content="noindex">', 'private/index.html')

    await savePage('<meta http-equiv="refresh" content="0;url=/">', 'old/index.html')

    await savePage(`${complete}<link rel="icon" href="data:image/svg+xml,<svg/>">
      <link rel="icon" href="https://cdn.example/icon.png" sizes="32x32">
      <link rel="manifest" href="https://cdn.example/app.webmanifest">`)

    expect(await codes()).toEqual([])
  })

  test('checks declared sizes against PNG and ICO files and ignores vectors', async () => {
    await save('icon.png', await png(32))

    await save('icon.ico', ico(await png(16), 16, 256))

    await save('icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>')

    await savePage(`${complete}<link rel="icon" href="/icon.png?v=1" sizes="32x32">
      <link rel="icon" href="/icon.ico" sizes="16X16 256x256"><link rel="icon" href="/icon.svg" sizes="any 48x48">`)

    expect(await audit()).toEqual([])

    await savePage(`${complete}<link rel="icon" href="/icon.png" sizes="48x48">
      <link rel="icon" href="/icon.ico" sizes="16x16 32x32">`)

    expect((await audit()).map(item => [item.code, item.severity])).toEqual([
      ['icon-size-mismatch', 'warning'],
      ['icon-size-mismatch', 'warning']
    ])
  })

  test('rejects unreadable, truncated and external icon files', async () => {
    await writeFile(path.join(root, 'secret.png'), await png(32))

    await symlink(path.join(root, 'secret.png'), path.join(directory, 'linked.png'))

    await save('text.png', 'not an image')

    await save('short.ico', ico(await png(16), 16).subarray(0, 30))

    await savePage(`${complete}<link rel="icon" href="/linked.png"><link rel="icon" href="/text.png">
      <link rel="icon" href="/short.ico"><link rel="icon" href="/${encodeURIComponent('../secret.png')}"><link rel="icon" href="http://[">`)

    expect((await audit()).map(item => [item.code, item.severity])).toEqual([
      ['invalid-icon-path', 'error'],
      ['invalid-icon-file', 'error'],
      ['invalid-icon-file', 'error'],
      ['invalid-icon-path', 'error'],
      ['invalid-icon-url', 'error']
    ])
  })

  test('resolves relative links against the page or its base URL', async () => {
    const tags = `${complete}<link rel="icon" href="icon.png">`

    await save('icon.png', await png(32))

    await savePage(`<base href="/">${tags}`, 'docs/index.html')

    expect(await codes()).toEqual([])

    await savePage(tags, 'docs/index.html')

    expect(await codes()).toEqual(['missing-icon-file'])
  })

  test('warns about colors that browsers ignore', async () => {
    const page = (color: string) => savePage(`${complete.replace('#000000', color)}<link rel="icon" href="data:,">`)

    for (const color of ['#fff', '#112233cc', 'RebeccaPurple', 'rgb(0 0 0 / 50%)', 'oklch(60% 0.1 200)']) {
      await page(color)

      expect(await codes()).toEqual([])
    }

    for (const color of ['#12', '112233', 'var(--brand)', 'not-a-color']) {
      await page(color)

      expect(await codes({ requireThemeColor: false })).toEqual(['invalid-theme-color'])
    }
  })

  test('explains what a manifest lacks before the site can be installed', async () => {
    await savePage(`${complete}<link rel="icon" href="data:,">`)

    expect(await codes({ requireInstallable: true })).toEqual(['missing-web-manifest'])

    await savePage(`${complete}<link rel="icon" href="data:,"><link rel="manifest" href="/site.webmanifest">`)

    await save('icon.png', await png(192))

    await save(
      'site.webmanifest',
      JSON.stringify({
        icons: [{ purpose: 'maskable', sizes: '192x192', src: 'icon.png' }],
        theme_color: 'nope'
      })
    )

    expect(await codes()).toEqual(['invalid-web-manifest-color'])

    const [, gaps] = await audit({ requireInstallable: true })

    expect(gaps).toMatchObject({ code: 'web-manifest-not-installable', severity: 'warning' })

    for (const gap of ['a name', 'start_url', 'display', '192x192', '512x512']) expect(gaps?.message).toContain(gap)

    await save('icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>')

    await save(
      'site.webmanifest',
      JSON.stringify({
        display: 'standalone',
        icons: [{ sizes: 'any', src: 'icon.svg' }],
        short_name: 'App',
        start_url: '/'
      })
    )

    expect(await codes({ requireInstallable: true })).toEqual([])
  })

  test('reads a manifest saved with a byte-order mark', async () => {
    await savePage(`${complete}<link rel="icon" href="data:,"><link rel="manifest" href="/site.webmanifest">`)

    await save('site.webmanifest', `\uFEFF${JSON.stringify({ theme_color: '#123456' })}`)

    expect(await codes()).toEqual([])
  })

  test('checks a shared manifest once and resolves its icons against the manifest', async () => {
    const tags = `${complete}<link rel="icon" href="data:,"><link rel="manifest" href="/app/site.webmanifest">`

    await savePage(tags)

    await savePage(tags, 'docs/index.html')

    expect(await codes()).toEqual(['missing-web-manifest-file'])

    for (const source of ['{', '[]', '{"icons":[{"sizes":"1x1"}]}']) {
      await save('app/site.webmanifest', source)

      expect(await codes()).toEqual(['invalid-web-manifest'])
    }

    await save('app/icon.png', await png(192))

    await save(
      'app/site.webmanifest',
      JSON.stringify({
        icons: [{ sizes: '192x192', src: 'icon.png' }, { sizes: '512x512', src: 'icon.png' }, { src: '/icon.png' }]
      })
    )

    expect(await codes({ requireManifest: true })).toEqual(['icon-size-mismatch', 'missing-icon-file'])

    await savePage(`${complete}<link rel="icon" href="data:,"><link rel="manifest" href="http://[">`)

    await rm(path.join(directory, 'docs'), { recursive: true })

    expect(await codes()).toEqual(['invalid-web-manifest-url'])
  })
})
