import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { auditSite, type SiteAuditOptions } from '../src/audit.js'
import { createAlternateLinksAuditRule, createSitemapAuditRule, standardAuditRules } from '../src/audit-rules.js'
import { createRouteManifest } from '../src/route-manifest.js'
import { defineSite } from '../src/site.js'

const siteUrl = 'https://example.com'
const site = defineSite({ siteName: 'Example', siteUrl })
const description = 'A detailed guide to using A & B together in your first project.'
const title = 'A & B'
const page = { description, image: { alt: 'Example card', url: '/card.svg' }, pathname: '/', title }

const browserTags = `<meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <meta name="theme-color" content="#000000">
  <link rel="icon" href="data:,"><link rel="apple-touch-icon" href="data:,">`

const head = site.html(page)
const schema = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script>'
let directory: string

const savePage = async (tags: string, route = '/') => {
  const folder = path.join(directory, route)

  await mkdir(folder, { recursive: true })

  await writeFile(
    path.join(folder, 'index.html'),
    `<html lang="en"><head>${browserTags}${tags}</head>
    <body><h1>Guide</h1>${schema}</body></html>`
  )
}

const saveSitemap = async (...routes: string[]) => {
  const entries = routes.map(route => `<url><loc>${route}</loc></url>`).join('')

  await writeFile(path.join(directory, 'sitemap.xml'), `<urlset>${entries}</urlset>`)
}

const audit = (options: Partial<SiteAuditOptions> = {}) => auditSite({ directory, launch: true, siteUrl, ...options })

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'santi-og-launch-'))

  await writeFile(path.join(directory, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`)

  await writeFile(
    path.join(directory, 'card.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"/>'
  )

  await saveSitemap(`${siteUrl}/`)
})

afterEach(async () => {
  await rm(directory, { force: true, recursive: true })
})

describe('launch audits', () => {
  test('never approves a missing, empty or fully excluded build', async () => {
    for (const folder of [directory, path.join(directory, 'missing')]) {
      expect(await auditSite({ directory: folder })).toMatchObject({
        issues: [{ code: 'no-html-pages', severity: 'error' }],
        passed: false
      })
    }

    await savePage(head)

    expect((await audit({ exclude: ['index.html'] })).passed).toBe(false)
  })

  test('requires a production URL and explicit inputs for manifest text checks', async () => {
    await expect(auditSite({ directory, launch: true })).rejects.toThrow('--site-url')

    await expect(audit({ siteUrl: 'http://localhost:4321' })).rejects.toThrow('public HTTP')

    await expect(audit({ launch: { matchManifestMetadata: true } })).rejects.toThrow('manifest')
  })

  test('uses all robots tags, respects noindex and requires designated public routes', async () => {
    await savePage(`${head}<meta name="ROBOTS" content="NONE">`)

    expect((await audit({ launch: false })).passed).toBe(true)

    expect((await audit()).issues.map(item => item.code)).toContain('no-indexable-pages')

    await savePage(`${head}<meta name="robots" content="max-image-preview: none">`)

    await savePage('<meta http-equiv="refresh" content="0;url=/">', '/old/')

    await savePage(`${head}<meta name="robots" content="noindex follow">`, '/private/')

    expect((await audit()).issues).toEqual([])

    const result = await audit({ launch: { requiredRoutes: ['/', '/old', '/private/', '/missing'] } })

    expect(result.issues.map(item => [item.code, item.route])).toEqual([
      ['missing-indexable-route', '/old'],
      ['missing-indexable-route', '/private/'],
      ['missing-indexable-route', '/missing']
    ])
  })

  test('catches wrong origins and inconsistent social targets without rejecting intentional syndication', async () => {
    const canonical = 'https://publisher.example/article/'

    await savePage(site.html({ ...page, canonical }))

    expect((await audit({ launch: false })).passed).toBe(true)

    expect((await audit()).issues.map(item => item.code)).toEqual(['canonical-origin-mismatch'])

    expect((await audit({ launch: { externalCanonicals: { '/': canonical } } })).passed).toBe(true)

    await savePage(
      head
        .replace(
          'property="og:url" content="https://example.com/"',
          'property="og:url" content="https://preview.example/"'
        )
        .replace('name="twitter:url" content="https://example.com/"', 'name="twitter:url" content="/relative"')
        .replace(
          'name="twitter:image" content="https://example.com/card.svg"',
          'name="twitter:image" content="http://localhost/404"'
        )
        .replace(
          'property="og:image" content="https://example.com/card.svg"',
          'property="og:image" content="/card.svg"'
        )
    )

    expect((await audit()).issues.map(item => item.code)).toEqual([
      'og-url-mismatch',
      'invalid-twitter-url',
      'invalid-og-image',
      'invalid-twitter-image'
    ])
  })

  test('reports duplicate head tags, invalid structured data and blank or invalid social fields', async () => {
    await savePage(`${head.replace('summary_large_image', 'large').replace('content="Example card"', 'content="   "')}
      <title>Duplicate</title><link rel="canonical" href="${siteUrl}/">
      <meta name="description" content="Duplicate">
      <meta name="googlebot" content="noindex">
      <meta property="og:title" content="Different">
      <script type="application/ld+json">{broken}</script>`)

    const result = await audit()

    expect(result.passed).toBe(false)

    expect(result.issues.map(issue => issue.code)).toEqual(
      expect.arrayContaining([
        'missing-og-image-alt',
        'multiple-title',
        'multiple-canonical',
        'multiple-description',
        'multiple-og-title',
        'invalid-json-ld',
        'invalid-twitter-card',
        'googlebot-noindex'
      ])
    )
  })

  test('retains a structured report for missing or malformed route manifests', async () => {
    await savePage(head)

    const manifest = path.join(directory, 'manifest.json')

    expect((await audit({ manifest })).issues.map(item => item.code)).toEqual(['missing-route-manifest'])

    for (const contents of [
      '{',
      'null',
      '{"generatorVersion":"2","version":2,"routes":{}}',
      '{"routes":{"/":{"pathname":"/"}}}'
    ]) {
      await writeFile(manifest, contents)

      expect((await audit({ manifest })).issues.map(item => item.code)).toEqual(['invalid-route-manifest'])
    }
  })

  test('allows cards on noindex pages only by request and still checks their images', async () => {
    const feedback = { ...page, pathname: '/feedback', robots: { index: false } }

    const manifest = createRouteManifest(
      [
        { ...site.card(page), output: 'card.svg' },
        { ...site.card(feedback), output: 'feedback.svg' }
      ],
      { routeManifest: { publicPath: '/' } }
    )

    const options = { allowNoindexCards: true, manifest }

    await savePage(head)

    await savePage(site.html(feedback), '/feedback/')

    await savePage(site.html({ ...feedback, pathname: '/private/' }), '/private/')

    expect((await audit({ manifest })).issues).toMatchObject([{ code: 'orphan-route-card', route: '/feedback/' }])

    expect((await audit(options)).issues).toMatchObject([{ code: 'route-card-image-mismatch' }])

    const html = site.html({ ...feedback, image: { ...page.image, url: '/feedback.svg' } })

    await savePage(html, '/feedback/')

    expect((await audit(options)).issues).toMatchObject([{ code: 'missing-image-file' }])

    await writeFile(
      path.join(directory, 'feedback.svg'),
      '<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg"/>'
    )

    expect((await audit(options)).issues).toEqual([])

    await savePage(html.replace('property="og:image"', 'property="ignored"'), '/feedback/')

    expect((await audit(options)).issues).toMatchObject([{ code: 'missing-og-image' }])

    await savePage('<meta http-equiv="refresh" content="0;url=/">', '/feedback/')

    expect((await audit(options)).issues).toContainEqual(expect.objectContaining({ code: 'orphan-route-card' }))

    await rm(path.join(directory, 'feedback'), { recursive: true })

    expect((await audit(options)).issues).toMatchObject([{ code: 'orphan-route-card' }])
  })

  test('checks language and destination together even when several languages use the same URL', async () => {
    const alternates = [
      { href: '/', language: 'en' },
      { href: new URL('/es/', siteUrl), language: 'es' },
      { href: '/', language: 'x-default' }
    ]

    const rule = createAlternateLinksAuditRule({
      expectedAlternates: () => alternates,
      expectedHrefs: () => ['/', '/es/'],
      requireLocalTargets: false
    })

    const options = { siteRules: [rule] }

    await savePage(
      site.html({
        ...page,
        alternates: [
          { href: '/es/', language: 'en' },
          { href: '/', language: 'es' }
        ]
      })
    )

    expect((await audit(options)).issues.map(item => item.code)).toEqual(Array(3).fill('missing-configured-alternate'))

    const uppercase = alternates.map(link => ({ ...link, language: link.language.toUpperCase() }))

    await savePage(site.html({ ...page, alternates: uppercase }))

    expect((await audit(options)).issues).toEqual([])
  })

  test('matches decoded copy against the manifest only when requested', async () => {
    const manifest = createRouteManifest([{ ...site.card(page), output: 'card.svg' }], {
      routeManifest: { publicPath: '/' }
    })

    await savePage(`<!-- <title>Ignored</title> -->${head}`)

    const launch = { matchManifestMetadata: true }

    expect((await audit({ launch, manifest })).issues).toEqual([])

    await savePage(site.html({ ...page, description: 'Updated description.', title: 'Updated title' }))

    expect((await audit({ manifest })).passed).toBe(true)

    expect((await audit({ launch, manifest })).issues.map(item => item.code)).toEqual([
      'route-card-title-mismatch',
      'route-card-description-mismatch'
    ])
  })

  test('reports configurable snippet budgets and repeated descriptions without changing warning severity', async () => {
    await savePage(head)

    await savePage(site.html({ ...page, pathname: '/docs/', title: 'Docs' }).replaceAll('&amp;', '&#38;'), '/docs/')

    await saveSitemap(`${siteUrl}/`, `${siteUrl}/docs/`)

    const launch = { maxDescriptionLength: 40, maxTitleLength: 4 }

    expect(await audit({ launch })).toMatchObject({ errors: 0, passed: true, warnings: 5 })

    expect(await audit({ failOnWarnings: true, launch })).toMatchObject({ errors: 0, passed: false, warnings: 5 })

    expect((await audit({ launch: { requireUniqueDescriptions: false } })).issues).toEqual([])
  })

  test('checks local sitemap index targets and ignores commented-out routes', async () => {
    await savePage(head)

    await writeFile(
      path.join(directory, 'sitemap.xml'),
      `<sitemapindex>
      <sitemap><loc>${siteUrl}/sitemap-0.xml</loc></sitemap>
      <!-- <loc>${siteUrl}/</loc> -->
    </sitemapindex>`
    )

    expect((await audit()).issues.map(item => item.code)).toEqual(['missing-sitemap-file', 'missing-sitemap-route'])
  })

  test('reads sitemap URLs written as CDATA or with entities', async () => {
    await savePage(site.html({ ...page, pathname: '/a&b/' }), '/a&b')

    for (const location of [`<![CDATA[${siteUrl}/a&b/]]>`, `${siteUrl}/a&#38;b/`, `${siteUrl}/a&#x26;b/`]) {
      await writeFile(path.join(directory, 'sitemap.xml'), `<urlset><url><loc>${location}</loc></url></urlset>`)

      expect((await audit()).issues, location).toEqual([])
    }

    // Decoded once: &amp;lt; is the text &lt;, not a < character.
    await saveSitemap(`${siteUrl}/a&amp;b/`, `${siteUrl}/&amp;lt;x/`)

    expect((await audit()).issues.map(item => [item.code, item.route])).toEqual([['orphan-sitemap-route', '/&lt;x/']])
  })

  test('keeps configured standards, checks local sitemap coverage and ignores shared external entries', async () => {
    await savePage(head)

    await saveSitemap('https://other.example/', '/relative')

    const result = await audit({ ...standardAuditRules(), failOnWarnings: false })

    expect(result.issues.map(item => item.code)).toEqual(['invalid-sitemap-url', 'missing-sitemap-route'])

    expect(result.passed).toBe(false)

    await saveSitemap('https://other.example/')

    const siteRules = [
      createSitemapAuditRule({ excludeRoutes: ['/'] }),
      createAlternateLinksAuditRule({ requireXDefault: true })
    ]

    expect((await audit({ siteRules })).issues.map(item => item.code)).toEqual(['missing-x-default'])
  })

  test('matches encoded sitemap and canonical URLs to built folders', async () => {
    const encoded = site.html({ ...page, pathname: '/caf%C3%A9/' })

    await savePage(encoded, '/café')

    await saveSitemap(`${siteUrl}/caf%C3%A9/`)

    expect((await audit()).issues).toEqual([])

    await saveSitemap(`${siteUrl}/caf%C3%A9/`, `${siteUrl}/t%C3%A9/`)

    expect((await audit()).issues.map(item => item.code)).toEqual(['orphan-sitemap-route'])
  })

  test('accepts an equivalent spelling of a syndicated canonical, but not another destination', async () => {
    await savePage(head.replaceAll(`${siteUrl}/"`, 'https://publisher.example"'))

    const codes = async (external: string) =>
      (await audit({ launch: { externalCanonicals: { '/': external } } })).issues.map(item => item.code)

    expect(await codes('https://publisher.example')).toEqual([])

    expect(await codes('https://publisher.example/other')).toEqual(['canonical-origin-mismatch'])

    expect(await codes('not a URL')).toEqual(['canonical-origin-mismatch'])
  })

  test('reports conflicting and repeated X copy', async () => {
    await savePage(`${head}<meta name="twitter:title" content="Other">
      <meta name="twitter:description" content="${description.replace('&', '&amp;')}">`)

    expect((await audit()).issues).toMatchObject([
      { code: 'multiple-twitter-title', severity: 'error' },
      { code: 'multiple-twitter-description', severity: 'warning' }
    ])
  })

  test('reads both keys of a combined tag and robots directives in the body', async () => {
    const combined = head
      .replace(/<meta name="description"[^>]*>/u, '')
      .replace('<meta property="og:description"', '<meta name="description" property="og:description"')

    await savePage(combined)

    expect((await audit()).issues).toEqual([])

    await savePage(`${head}</head><body><template><meta name="robots" content="noindex"></template>`)

    expect((await audit()).pages[0]?.indexable).toBe(true)

    await savePage(`${head}</head><body><meta name="robots" content="noindex">`)

    expect((await audit()).pages[0]?.indexable).toBe(false)
  })

  test('matches robots rules against the published form of a path', async () => {
    await savePage(site.html({ ...page, pathname: '/caf%C3%A9/' }), '/café')

    await saveSitemap(`${siteUrl}/caf%C3%A9/`)

    for (const rule of ['/caf%C3%A9/', '/café/']) {
      await writeFile(
        path.join(directory, 'robots.txt'),
        `User-agent: *\nDisallow: ${rule}\nSitemap: ${siteUrl}/sitemap.xml\n`
      )

      expect((await audit()).issues).toMatchObject([{ code: 'robots-blocked-route', route: '/café/' }])
    }
  })

  test('reports a Googlebot block in the body instead of silently dropping the page', async () => {
    await savePage(`${head}</head><body><meta name="googlebot" content="noindex">`)

    const result = await audit()

    expect(result.issues.map(item => item.code)).toEqual(['googlebot-noindex'])

    expect(result.pages[0]?.indexable).toBe(true)
  })
})
