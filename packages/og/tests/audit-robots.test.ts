import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, onTestFinished, test } from 'vitest'

import type { AuditedPage, AuditSiteRuleContext } from '../src/audit.js'
import { createRobotsAuditRule } from '../src/audit-rules.js'

const page = (route: string, extra: Partial<AuditedPage> = {}): AuditedPage => ({
  alternates: [],
  file: `${route}index.html`,
  indexable: true,
  route,
  schemaTypes: [],
  ...extra
})

const site = async (robots: string, pages: AuditedPage[] = [page('/')]): Promise<AuditSiteRuleContext> => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-robots-'))
  const directory = path.join(root, 'dist')

  onTestFinished(() => rm(root, { force: true, recursive: true }))

  await mkdir(directory)

  await writeFile(path.join(directory, 'robots.txt'), robots)

  return { directory, launch: true, pages, siteUrl: new URL('https://example.com/') }
}

describe('launch robots audit', () => {
  test('keeps strict crawler and sitemap checks opt-in', async () => {
    const context = await site('User-agent: *\nDisallow: /\nSitemap: /sitemap.xml')
    const audit = createRobotsAuditRule()

    expect(await audit({ ...context, launch: false })).toEqual([])

    expect((await audit(context)).map(item => item.code)).toEqual(['robots-blocked-route', 'invalid-robots-sitemap'])
  })

  test('merges wildcard groups and applies the longest rule, preferring Allow on ties', async () => {
    const context = await site(
      `User-agent: *
User-Agent: specific
Disallow: / # block by default
Allow: /docs/
Disallow: /docs/private/
User-agent: other
Disallow: /docs/
Allow: /
User-agent: *
Disallow: /shared/
Allow: /shared/
Allow: /docs/private/public/
`,
      [
        page('/'),
        page('/docs/'),
        page('/docs/private/'),
        page('/docs/private/public/'),
        page('/shared/'),
        page('/skip/', { indexable: false })
      ]
    )

    const issues = await createRobotsAuditRule({ requireSitemap: false })(context)

    expect(issues.map(item => [item.code, item.route, item.severity])).toEqual([
      ['robots-blocked-route', '/', 'error'],
      ['robots-blocked-route', '/docs/private/', 'error']
    ])
  })

  test('checks each distinct local social image including queries and ignores agent-specific rules', async () => {
    const context = await site(
      `User-agent: *
Disallow:
Disallow: /og/*.webp$
Disallow: /*/thumb*?v=*
Allow: /og/public/
User-agent: other
Disallow: /
`,
      [
        page('/', { image: '/og/one.webp', twitterImage: 'https://example.com/og/one.webp' }),
        page('/docs/', { image: '/og/two.webp?v=1', twitterImage: 'thumb.png?v=2' }),
        page('/other/', { image: 'https://cdn.example.com/og/three.webp', twitterImage: '/og/public/card.webp' }),
        page('/hidden/', { image: '/og/private.webp', indexable: false }),
        page('/invalid/', { image: 'http://[' })
      ]
    )

    const issues = await createRobotsAuditRule({ requireSitemap: false })(context)

    expect(issues.map(item => [item.code, item.route])).toEqual([
      ['robots-blocked-image', '/'],
      ['robots-blocked-image', '/docs/']
    ])

    expect(issues[1]?.message).toContain('/docs/thumb.png?v=2')
  })

  test('accepts local and external sitemaps with inline comments', async () => {
    const context = await site(
      `User-agent: * # public
Disallow: /$
Allow: /$ # exact exception
Sitemap: https://example.com/sitemap-index.xml # local
Sitemap: https://cdn.example.com/sitemap.xml
`,
      [page('/'), page('/docs/')]
    )

    await writeFile(path.join(context.directory, 'sitemap-index.xml'), '<urlset/>')

    const issues = await createRobotsAuditRule({
      expectedSitemaps: ['https://example.com/sitemap-index.xml'],
      requiredDirectives: [{ name: 'Allow', value: '/$' }]
    })(context)

    expect(issues).toEqual([])
  })

  test('reports missing files and rejects unsafe, malformed and non-HTTP sitemap URLs', async () => {
    const context = await site(`User-agent: *
Sitemap: https://example.com/missing.xml
Sitemap: https://example.com/
Sitemap: https://example.com/%2e%2e%2foutside.xml
Sitemap: https://example.com/link.xml
Sitemap: https://example.com/%invalid.xml
Sitemap: ftp://example.com/sitemap.xml
Sitemap: https://[
`)

    const outside = path.join(context.directory, '..', 'outside.xml')

    await writeFile(outside, '<urlset/>')

    await symlink(outside, path.join(context.directory, 'link.xml'))

    const issues = await createRobotsAuditRule()(context)

    expect(issues.map(item => item.code)).toEqual([
      'missing-robots-sitemap-file',
      'missing-robots-sitemap-file',
      'invalid-robots-sitemap',
      'invalid-robots-sitemap',
      'invalid-robots-sitemap',
      'invalid-robots-sitemap',
      'invalid-robots-sitemap'
    ])
  })
})
