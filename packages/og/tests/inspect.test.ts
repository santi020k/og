import { describe, expect, test } from 'vitest'

import {
  assertPublicInspectionUrl,
  inspectHtml,
  inspectSite,
  inspectUrl,
  scoreInspectionChecks
} from '../src/inspect.js'

const completeHtml = `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="theme-color" content="#07110e">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>Portable metadata inspector</title>
<meta name="description" content="Inspect Open Graph and page metadata before sharing a website with the rest of the world.">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://example.com/final">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Example">
<meta property="og:title" content="Portable metadata inspector">
<meta property="og:description" content="Inspect Open Graph and page metadata before sharing.">
<meta property="og:url" content="https://example.com/final">
<meta property="og:image" content="/social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Metadata inspection result">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:url" content="https://example.com/final">
<meta name="twitter:title" content="Portable metadata inspector">
<meta name="twitter:description" content="Inspect Open Graph and page metadata before sharing.">
<meta name="twitter:image" content="/social.png">
<meta name="twitter:image:alt" content="Metadata inspection result">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"}</script>
</head><body><h1>Inspector</h1></body></html>`

const pngHeader = (): Uint8Array => {
  const bytes = new Uint8Array(24)
  const view = new DataView(bytes.buffer)

  bytes.set([137, 80, 78, 71, 13, 10, 26, 10])

  view.setUint32(16, 1200)

  view.setUint32(20, 630)

  return bytes
}

const webpLosslessHeader = (): Uint8Array => {
  const bytes = new Uint8Array(30)

  bytes.set(new TextEncoder().encode('RIFF'), 0)

  bytes.set(new TextEncoder().encode('WEBP'), 8)

  bytes.set(new TextEncoder().encode('VP8L'), 12)

  bytes.set([0x2f, 0xaf, 0x44, 0x9d, 0x00], 20)

  return bytes
}

describe('metadata inspector', () => {
  test('scores passes fully, warnings partially, and errors without credit', () => {
    expect(
      scoreInspectionChecks([
        { code: 'pass', label: 'Pass', message: 'Passed.', status: 'pass' },
        { code: 'warning', label: 'Warning', message: 'Warning.', status: 'warning' },
        { code: 'error', label: 'Error', message: 'Failed.', status: 'error' }
      ])
    ).toBe(50)

    expect(scoreInspectionChecks([])).toBe(0)
  })

  test('parses metadata and reports actionable checks', () => {
    const result = inspectHtml(completeHtml, 'https://example.com/final')

    expect(result.metadata.schemaTypes).toEqual(['WebSite'])

    expect(result.metadata.openGraph['og:image']).toBe('/social.png')

    expect(result.checks.filter(item => item.status === 'error')).toEqual([])
  })

  test('reads the actual head once and prefers the first image over fallback metadata', () => {
    const source = completeHtml
      .replace(
        '<head>',
        `<head><!-- <meta name="robots" content="noindex"> -->
        <script>const example = '<meta property="og:url" content="bad"><h1>Fake</h1>'</script>`
      )
      .replace('<title>Portable metadata inspector</title>', '<title>Books &amp; tools &amp;lt;</title>')
      .replace('</head>', '<meta property="og:image" content="https://cdn.example/fallback.jpg"></head>')
      .replace('</body>', '<template><h1>Template</h1></template><svg><title>Icon</title></svg></body>')

    const result = inspectHtml(source, 'https://example.com/final')

    expect(result.metadata.title).toBe('Books & tools &lt;')

    expect(result.metadata.openGraph['og:image']).toBe('/social.png')

    expect(result.checks.filter(item => item.status !== 'pass')).toEqual([])
  })

  test('reports browser tags and recommends the missing ones', () => {
    const { checks, metadata } = inspectHtml(completeHtml, 'https://example.com/final')
    const bare = inspectHtml('<html lang="en"><head><title>Bare</title></head></html>', 'https://example.com/')
    const codes = ['charset', 'viewport', 'favicon', 'apple-touch-icon', 'theme-color']

    expect(metadata.browser).toEqual({
      appleIcons: [{ href: '/apple-touch-icon.png' }],
      charset: 'utf-8',
      icons: [{ href: '/favicon.svg', type: 'image/svg+xml' }],
      themeColors: ['#07110e'],
      viewport: 'width=device-width'
    })

    expect(checks.filter(item => codes.includes(item.code) && item.status === 'pass')).toHaveLength(codes.length)

    expect(bare.checks.filter(item => item.status === 'warning').map(item => item.code)).toEqual(
      expect.arrayContaining(codes)
    )
  })

  test('accepts the encoding from the response header', async () => {
    const inspect = async (contentType: string) => {
      const fetcher: typeof fetch = () =>
        Promise.resolve(
          new Response('<html lang="en"><head><title>Header</title></head></html>', {
            headers: { 'content-type': contentType }
          })
        )

      const { checks } = await inspectUrl('https://example.com/', { fetcher })

      return checks.find(item => item.code === 'charset')?.status
    }

    expect(await inspect('text/html; charset=utf-8')).toBe('pass')

    expect(await inspect('text/html')).toBe('warning')
  })

  test('flags indexing blocks, conflicting SEO tags and broken social values', () => {
    const source = completeHtml
      .replace('content="1200"', 'content="0"')
      .replace(
        'name="twitter:url" content="https://example.com/final"',
        'name="twitter:url" content="https://example.com/"'
      )
      .replace(
        '</head>',
        `<meta name="robots" content="noindex, follow">
        <meta name="description" content="duplicate">
        <script type="application/ld+json">not valid</script></head>`
      )

    const { checks } = inspectHtml(source, 'https://example.com/final')

    expect(checks.filter(item => item.status === 'error').map(item => item.code)).toEqual(
      expect.arrayContaining([
        'twitter-url-mismatch',
        'noindex',
        'multiple-description',
        'invalid-json-ld',
        'invalid-og-image-width'
      ])
    )
  })

  test('resolves a relative canonical against the page and recommends an absolute URL', () => {
    const inspect = (canonical: string) =>
      inspectHtml(
        completeHtml.replace('rel="canonical" href="https://example.com/final"', `rel="canonical" href="${canonical}"`),
        'https://example.com/final'
      )
        .checks.filter(item => item.status !== 'pass')
        .map(item => [item.code, item.status])

    expect(inspect('/final')).toEqual([['relative-canonical', 'warning']])

    expect(inspect('mailto:hello@example.com')).toContainEqual(['invalid-canonical', 'error'])
  })

  test('follows redirects and inspects social image bytes', async () => {
    const fetcher: typeof fetch = input => {
      const url = new URL(input instanceof Request ? input.url : input)

      if (url.pathname === '/start') {
        return Promise.resolve(new Response(null, { headers: { location: '/final' }, status: 302 }))
      }

      if (url.pathname === '/social.png') {
        return Promise.resolve(new Response(pngHeader(), { headers: { 'content-type': 'image/png' } }))
      }

      if (url.pathname.includes('icon')) {
        return Promise.resolve(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }))
      }

      return Promise.resolve(new Response(completeHtml, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    }

    const result = await inspectUrl('https://example.com/start', { fetcher })

    expect(result.finalUrl).toBe('https://example.com/final')

    expect(result.redirects).toEqual(['https://example.com/final'])

    expect(result.image).toMatchObject({ height: 630, status: 200, width: 1200 })

    expect(result.summary.error).toBe(0)

    expect(result.score).toBe(100)
  })

  test.each([
    ['noindex, nofollow', true],
    ['Googlebot: none', true],
    ['max-image-preview: none', false],
    ['other: noindex', false],
    ['other: noindex, nofollow', false],
    ['other: nofollow, noindex', false],
    ['other: nofollow, googlebot: nofollow, noindex', true],
    ['max-snippet: 20, noindex', true]
  ] as const)('checks indexing in the final X-Robots-Tag header %s', async (value, blocked) => {
    const fetcher: typeof fetch = () =>
      Promise.resolve(
        new Response('<title>Example</title>', {
          headers: { 'content-type': 'text/html', 'x-robots-tag': value }
        })
      )

    const result = await inspectUrl('https://example.com/', { fetcher })

    expect(result.checks.some(item => item.code === 'x-robots-noindex' && item.status === 'error')).toBe(blocked)
  })

  describe('linked icon and manifest files', () => {
    const page = 'https://example.com/docs/'
    const type = (value: string) => ({ headers: { 'content-type': value } })
    const image = () => new Response(pngHeader(), type('image/png'))

    const inspect = async (
      tags: string,
      files: Readonly<Record<string, () => Response>>,
      authorizeUrl?: (url: URL) => void
    ) => {
      const requested: string[] = []

      const fetcher: typeof fetch = input => {
        const { href } = new URL(input instanceof Request ? input.url : input)

        requested.push(href)

        if (href === page) return Promise.resolve(new Response(`<head>${tags}</head>`, type('text/html')))

        return Promise.resolve(files[href]?.() ?? new Response('Not found', { status: 404 }))
      }

      const { checks } = await inspectUrl(page, { fetcher, ...(authorizeUrl ? { authorizeUrl } : {}) })
      const statuses = (code: string) => checks.filter(item => item.code === code).map(item => item.status)

      return { checks, requested, statuses }
    }

    test('loads icons from the page, its base URL and the manifest', async () => {
      const { requested, statuses } = await inspect(
        `<base href="/assets/">
        <link rel="icon" href="icon.png" sizes="1200x630"><link rel="icon" href="data:,">
        <link rel="manifest" href="/app/site.webmanifest">`,
        {
          'https://example.com/app/icon.png': image,
          'https://example.com/app/site.webmanifest': () => new Response('{"icons":[{"src":"icon.png"}]}'),
          'https://example.com/assets/icon.png': image
        }
      )

      expect(statuses('icon-file')).toEqual(['pass'])

      expect(statuses('web-manifest')).toEqual(['pass'])

      expect(requested).toHaveLength(4)
    })

    test('checks manifest contents the way the build audit does', async () => {
      const manifest = async (contents: string) => {
        const { checks } = await inspect('<link rel="manifest" href="/site.webmanifest">', {
          'https://example.com/site.webmanifest': () => new Response(contents)
        })

        return checks.find(item => item.code === 'web-manifest')
      }

      expect(await manifest('{"theme_color":"var(--brand)"}')).toMatchObject({
        message: 'The web app manifest theme_color is not a CSS color: "var(--brand)"',
        status: 'warning'
      })

      expect(await manifest('{"icons":[{}]}')).toMatchObject({
        message: 'Every web app manifest icon needs a src.',
        status: 'error'
      })
    })

    test('reports missing icons, HTML fallback pages, wrong sizes and invalid manifests', async () => {
      const { statuses } = await inspect(
        `<link rel="icon" href="/missing.png"><link rel="icon" href="/fallback.ico">
        <link rel="icon" href="/large.png" sizes="32x32"><link rel="icon" href="http://[">
        <link rel="manifest" href="/site.webmanifest">`,
        {
          'https://example.com/fallback.ico': () => new Response('<html></html>', type('text/html')),
          'https://example.com/large.png': image,
          'https://example.com/site.webmanifest': () => new Response('<html></html>', type('text/html'))
        }
      )

      expect(statuses('icon-file')).toEqual(['error', 'error', 'warning', 'error'])

      expect(statuses('web-manifest')).toEqual(['error'])
    })

    test('accepts the default favicon.ico only when it is an image', async () => {
      const icon = 'https://example.com/favicon.ico'

      expect((await inspect('', { [icon]: image })).statuses('favicon')).toEqual(['pass'])

      expect(
        (await inspect('', { [icon]: () => new Response('<html></html>', type('text/html')) })).statuses('favicon')
      ).toEqual(['warning'])

      expect((await inspect('', {})).statuses('favicon')).toEqual(['warning'])
    })

    test('limits the number of requests and authorizes each one', async () => {
      const icons = Array.from({ length: 30 }, (_, index) => `<link rel="icon" href="/icon-${index}.png">`).join('')

      expect((await inspect(icons, {})).requested).toHaveLength(11)

      const { requested, statuses } = await inspect(
        '<link rel="icon" href="http://169.254.169.254/icon.png"><link rel="manifest" href="http://127.0.0.1/app.json">',
        {},
        assertPublicInspectionUrl
      )

      expect(requested).toEqual([page])

      expect([...statuses('icon-file'), ...statuses('web-manifest')]).toEqual(['error', 'error'])
    })

    test('recommends a valid theme color', async () => {
      const { checks } = await inspect('<meta name="theme-color" content="var(--brand)">', {})

      expect(checks.find(item => item.code === 'theme-color')).toMatchObject({ status: 'warning' })
    })
  })

  describe('recommended metadata', () => {
    const problems = (head: string, from = completeHtml) =>
      inspectHtml(from.replace('</head>', `${head}</head>`), 'https://example.com/final')
        .checks.filter(item => item.status !== 'pass')
        .map(item => item.code)

    const replaced = (search: string, value: string) =>
      inspectHtml(completeHtml.replace(search, value), 'https://example.com/final')
        .checks.filter(item => item.status !== 'pass')
        .map(item => item.code)

    test('passes a complete page', () => {
      expect(problems('')).toEqual([])
    })

    test('checks the type, site name and locale', () => {
      expect(replaced('content="website"', 'content="homepage"')).toEqual(['invalid-og-type'])

      expect(replaced('<meta property="og:site_name" content="Example">', '')).toEqual(['missing-og-site-name'])

      expect(problems('<meta property="og:locale" content="en-us">')).toEqual(['invalid-og-locale'])

      expect(problems('<meta property="og:locale" content="es_ES">')).toEqual(['og-locale-mismatch'])

      expect(problems('<meta property="og:locale" content="en_GB">')).toEqual([])
    })

    test('checks article dates', () => {
      const article = completeHtml.replace('content="website"', 'content="article"')

      expect(problems('', article)).toEqual(['missing-article-published-time'])

      expect(problems('<meta property="article:published_time" content="31/01/2026">', article)).toEqual([
        'invalid-article-published-time'
      ])

      expect(
        problems(
          `<meta property="article:published_time" content="2026-02-01T09:00:00+01:00">
        <meta property="article:modified_time" content="2026-01-31">`,
          article
        )
      ).toEqual(['article-modified-before-published'])

      expect(problems('<meta property="article:published_time" content="2026-01-31T09:00:00Z">', article)).toEqual([])

      expect(problems('<meta property="article:published_time" content="2026-02-30">', article)).toEqual([
        'invalid-article-published-time'
      ])

      // New in 2.0, so a page that passed before only scores lower.
      expect(
        inspectHtml(
          article.replace('</head>', '<meta property="article:published_time" content="soon"></head>'),
          'https://example.com/final'
        ).checks.find(item => item.code === 'invalid-article-published-time')?.status
      ).toBe('warning')

      expect(
        problems(
          `<meta property="article:published_time" content="2026-01-31T10:00:00.5+01:00">
        <meta property="article:modified_time" content="2026-01-31T09:00:00.4Z">`,
          article
        )
      ).toEqual(['article-modified-before-published'])
    })

    test('reads article dates without an offset the same way in every timezone', () => {
      const article = completeHtml.replace('content="website"', 'content="article"')
      const timezone = process.env.TZ

      try {
        for (const zone of ['UTC', 'Europe/Berlin', 'America/New_York', 'Asia/Tokyo']) {
          process.env.TZ = zone

          expect(
            problems(
              `<meta property="article:published_time" content="2026-01-31">
            <meta property="article:modified_time" content="2026-01-31T00:30">`,
              article
            )
          ).toEqual([])
        }
      } finally {
        if (timezone === undefined) delete process.env.TZ
        else process.env.TZ = timezone
      }
    })

    test('checks copy, image security and image proportions', () => {
      expect(
        replaced(
          '<title>Portable metadata inspector</title>',
          '<title>Inspect Open Graph and page metadata before sharing a website with the rest of the world.</title>'
        )
      ).toEqual(expect.arrayContaining(['description-repeats-title']))

      expect(replaced('content="/social.png"', 'content="http://example.com/social.png"')).toContain(
        'insecure-og-image'
      )

      expect(replaced('og:image:height" content="630"', 'og:image:height" content="1200"')).toEqual([
        'og-image-aspect-ratio'
      ])

      expect(
        inspectHtml(
          completeHtml
            .replace('og:image:width" content="1200"', 'og:image:width" content="1000"')
            .replace('og:image:height" content="630"', 'og:image:height" content="525"'),
          'https://example.com/final'
        )
          .checks.filter(item => item.status !== 'pass')
          .map(item => item.code)
      ).toEqual(['small-og-image'])

      expect(
        inspectHtml(
          completeHtml
            .replace('og:image:width" content="1200"', 'og:image:width" content="200"')
            .replace('og:image:height" content="630"', 'og:image:height" content="100"'),
          'https://example.com/final'
        )
          .checks.filter(item => item.status !== 'pass')
          .map(item => item.code)
      ).toEqual(['small-og-image'])

      expect(replaced('content="summary_large_image"', 'content="summary"')).toEqual([])
    })

    test('asks for a Schema.org context and a type in JSON-LD', () => {
      expect(replaced('{"@context":"https://schema.org","@type":"WebSite"}', '{"@type":"WebSite"}')).toEqual([
        'incomplete-json-ld'
      ])

      expect(
        replaced(
          '{"@context":"https://schema.org","@type":"WebSite"}',
          '{"@context":"https://schema.org","name":"Example"}'
        )
      ).toEqual(['json-ld', 'incomplete-json-ld'])

      expect(
        replaced(
          '{"@context":"https://schema.org","@type":"WebSite"}',
          '{"@context":"http://schema.org/","@graph":[{"@type":"WebSite"}]}'
        )
      ).toEqual([])
    })
  })

  describe('whole sites', () => {
    const origin = 'https://example.com'

    const page = (path: string, title = `Page ${path}`) =>
      completeHtml
        .replaceAll('https://example.com/final', `${origin}${path}`)
        .replace('<title>Portable metadata inspector</title>', `<title>${title}</title>`)
        .replace('name="description" content="Inspect', `name="description" content="${path} inspects`)
        .replaceAll('/social.png', `/social${path.replaceAll('/', '-')}.png`)

    const site = (files: Readonly<Record<string, string>>) => {
      const requested: string[] = []

      const fetcher: typeof fetch = input => {
        const url = new URL(input instanceof Request ? input.url : input)

        requested.push(url.href)

        if (url.pathname === '/favicon.svg')
          return Promise.resolve(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }))

        if (url.pathname.endsWith('.png'))
          return Promise.resolve(new Response(pngHeader(), { headers: { 'content-type': 'image/png' } }))

        const body = files[url.pathname]

        if (body === undefined) return Promise.resolve(new Response('Not found', { status: 404 }))

        const types: Readonly<Record<string, string>> = { '.txt': 'text/plain', '.xml': 'application/xml' }
        const type = types[url.pathname.slice(url.pathname.lastIndexOf('.'))] ?? 'text/html'

        return Promise.resolve(new Response(body, { headers: { 'content-type': type } }))
      }

      return { fetcher, requested }
    }

    test('follows robots.txt to a sitemap index and compares the pages', async () => {
      const { fetcher } = site({
        '/': page('/'),
        '/a/': page('/a/', 'Shared'),
        '/b/': page('/b/', 'Shared'),
        '/robots.txt': `Sitemap: ${origin}/index.xml`,
        '/index.xml': `<sitemapindex><sitemap><loc>${origin}/pages.xml</loc></sitemap></sitemapindex>`,
        '/pages.xml': `<urlset><!-- <url><loc>${origin}/old/</loc></url> -->
          <url><loc><![CDATA[${origin}/a/]]></loc></url><url><loc>${origin}/b/</loc></url>
          <url><loc>https://other.example/</loc></url><url><loc>${origin}/missing/</loc></url></urlset>`
      })

      const result = await inspectSite(origin, { fetcher })

      expect(result.sitemaps).toEqual([`${origin}/index.xml`, `${origin}/pages.xml`])

      expect(result.pages.map(item => item.finalUrl)).toEqual([`${origin}/`, `${origin}/a/`, `${origin}/b/`])

      expect(result.failures).toEqual([{ error: `${origin}/missing/ returned HTTP 404.`, url: `${origin}/missing/` }])

      expect(result.checks.filter(item => item.status !== 'pass').map(item => [item.code, item.status])).toEqual([
        ['duplicate-title', 'error']
      ])

      expect(result.score).toBe(0)
    })

    test('reads the sitemaps of an index in the order it lists them', async () => {
      const { fetcher } = site({
        '/': page('/'),
        '/a/': page('/a/'),
        '/b/': page('/b/'),
        '/robots.txt': `Sitemap: ${origin}/index.xml`,
        '/index.xml': `<sitemapindex><sitemap><loc>${origin}/first.xml</loc></sitemap>
          <sitemap><loc>${origin}/second.xml</loc></sitemap></sitemapindex>`,
        '/first.xml': `<urlset><url><loc>${origin}/a/</loc></url></urlset>`,
        '/second.xml': `<urlset><url><loc>${origin}/b/</loc></url></urlset>`
      })

      expect((await inspectSite(origin, { fetcher, limit: 1 })).sitemaps).toEqual([
        `${origin}/index.xml`,
        `${origin}/first.xml`
      ])

      expect((await inspectSite(origin, { fetcher })).sitemaps).toEqual([
        `${origin}/index.xml`,
        `${origin}/first.xml`,
        `${origin}/second.xml`
      ])
    })

    test('reads the pages of a site that redirects to another host', async () => {
      const www = 'https://www.example.com'

      const { fetcher } = site({
        '/': page('/'),
        '/a/': page('/a/'),
        '/robots.txt': `Sitemap: ${www}/sitemap.xml`,
        '/sitemap.xml': `<urlset><url><loc>${www}/</loc></url><url><loc>${www}/a/</loc></url>
          <url><loc>https://other.example/</loc></url></urlset>`
      })

      const redirecting: typeof fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input)

        if (url.host !== 'example.com') return fetcher(input, init)

        return Promise.resolve(new Response(null, { headers: { location: `${www}${url.pathname}` }, status: 301 }))
      }

      const result = await inspectSite(origin, { fetcher: redirecting })

      expect(result.sitemaps).toEqual([`${www}/sitemap.xml`])

      expect(result.pages.map(item => item.finalUrl)).toEqual([`${www}/`, `${www}/a/`])

      expect(result.failures).toEqual([])
    })

    test('falls back to the usual sitemap names and respects the limit', async () => {
      const { fetcher } = site({
        '/': page('/'),
        '/a/': page('/a/'),
        '/robots.txt': `Sitemap: ${origin}/gone.xml`,
        '/sitemap.xml': `<urlset><url><loc>${origin}/a/</loc></url><url><loc>${origin}/b/</loc></url></urlset>`
      })

      const result = await inspectSite(origin, { fetcher, limit: 2 })

      expect(result.sitemaps).toEqual([`${origin}/sitemap.xml`])

      expect(result.pages.map(item => item.finalUrl)).toEqual([`${origin}/`, `${origin}/a/`])

      expect(result.failures).toEqual([])

      await expect(inspectSite(origin, { fetcher, limit: 0 })).rejects.toThrow('page limit')
    })

    test('inspects only the given pages when there are several and authorizes every request', async () => {
      const { fetcher, requested } = site({ '/a/': page('/a/'), '/b/': page('/b/') })
      const authorized: string[] = []

      const result = await inspectSite([`${origin}/a/`, `${origin}/b/`], {
        authorizeUrl: url => {
          authorized.push(url.href)
        },
        fetcher
      })

      expect(result.sitemaps).toEqual([])

      expect(result.pages.flatMap(item => item.checks).filter(item => item.status !== 'pass')).toEqual([])

      expect(result.score).toBe(100)

      expect(result.checks.every(item => item.status === 'pass')).toBe(true)

      expect(authorized.sort()).toEqual(requested.sort())

      await expect(
        inspectSite(origin, {
          authorizeUrl: url => {
            if (url.pathname !== '/') throw new Error('blocked')
          },
          fetcher: site({ '/': page('/'), '/robots.txt': `Sitemap: ${origin}/sitemap.xml` }).fetcher
        })
      ).resolves.toMatchObject({ failures: [], sitemaps: [] })
    })
  })

  test('accepts localhost for local CLI use and rejects it for hosted inspection', async () => {
    const fetcher: typeof fetch = () =>
      Promise.resolve(
        new Response('<title>Local</title>', {
          headers: { 'content-type': 'text/html' }
        })
      )

    await expect(inspectUrl('localhost:4321', { fetcher })).resolves.toMatchObject({
      finalUrl: 'http://localhost:4321/'
    })

    expect(() => {
      assertPublicInspectionUrl(new URL('http://localhost:4321'))
    }).toThrow('CLI')

    expect(() => {
      assertPublicInspectionUrl(new URL('https://localhost.'))
    }).toThrow('CLI')

    expect(() => {
      assertPublicInspectionUrl(new URL('http://127.0.0.1'))
    }).toThrow('CLI')

    expect(() => {
      assertPublicInspectionUrl(new URL('http://[::1]'))
    }).toThrow('CLI')
  })

  test('blocks redirects into private networks before the second fetch', async () => {
    let requests = 0

    const fetcher: typeof fetch = () => {
      requests += 1

      return Promise.resolve(
        new Response(null, {
          headers: { location: 'http://169.254.169.254/latest' },
          status: 302
        })
      )
    }

    await expect(
      inspectUrl('https://example.com', {
        authorizeUrl: assertPublicInspectionUrl,
        fetcher
      })
    ).rejects.toThrow('CLI')

    expect(requests).toBe(1)
  })

  test('reads lossless WebP dimensions without a native image dependency', async () => {
    const html = completeHtml.replaceAll('/social.png', '/social.webp')

    const fetcher: typeof fetch = input => {
      const url = new URL(input instanceof Request ? input.url : input)

      return Promise.resolve(
        url.pathname === '/social.webp'
          ? new Response(webpLosslessHeader(), { headers: { 'content-type': 'image/webp' } })
          : new Response(html, { headers: { 'content-type': 'text/html' } })
      )
    }

    await expect(inspectUrl('https://example.com/final', { fetcher })).resolves.toMatchObject({
      image: { height: 630, width: 1200 }
    })
  })

  test('enforces HTML response limits and authorizes every redirect', async () => {
    const authorized: string[] = []

    const fetcher: typeof fetch = () =>
      Promise.resolve(
        new Response('x'.repeat(50), {
          headers: { 'content-type': 'text/html' }
        })
      )

    await expect(
      inspectUrl('https://example.com', {
        authorizeUrl: url => {
          authorized.push(url.href)
        },
        fetcher,
        maxHtmlBytes: 10
      })
    ).rejects.toThrow('byte limit')

    expect(authorized).toEqual(['https://example.com/'])
  })
})
