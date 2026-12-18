import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createHead } from 'unhead/server'
import { build, type Plugin } from 'vite'
import { afterEach, describe, expect, test } from 'vitest'

import { definePageMetadata, type SiteMetadataOptions } from '../src/metadata.js'
import { renderMetaTags } from '../src/metadata-html.js'
import { selectHeadTags } from '../src/metadata-select.js'
import { toUnhead } from '../src/metadata-unhead.js'
import { MetadataHead } from '../src/react.js'
import og, { htmlRoute, type OgViteOptions } from '../src/vite.js'

const site: SiteMetadataOptions = {
  icons: true,
  locale: 'en_US',
  publicImagePath: '/og',
  siteName: 'Example',
  siteUrl: 'https://example.com',
  themeColor: { dark: '#000000', light: '#ffffff' },
  titleTemplate: '%s — Example'
}

const page = definePageMetadata({
  alternates: [{ href: 'https://example.com/es/', language: 'es' }],
  description: 'A page whose metadata every framework renders the same way.',
  image: { alt: 'Example card', output: 'index.webp' },
  pathname: '/',
  title: 'Home'
})

const hidden = definePageMetadata({ ...page, pathname: '/private/', robots: { follow: false, index: false } })

/** Each rendered tag, with attributes in one order, so output from every framework can be compared. */
const tagsIn = (html: string): string[] =>
  [...html.matchAll(/<(title|meta|link)\b([^>]*)>(?:([^<]*)<\/title>)?/giu)]
    .flatMap(([, name = '', attributes = '', text]) => {
      const pairs = [...attributes.matchAll(/([\w:-]+)="([^"]*)"/gu)]
        .map(([, key = '', value = '']) => `${key.toLowerCase()}=${value}`)
        .sort()

      // Unhead adds charset and viewport by default; those are not page metadata.
      if (pairs.some(pair => pair.startsWith('charset=') || pair === 'name=viewport')) return []

      return [`${name.toLowerCase()} ${pairs.join(' ')}${text === undefined ? '' : ` ${text}`}`]
    })
    .sort()

const expected = tagsIn(renderMetaTags(selectHeadTags(page, site)))

describe('React', () => {
  const render = (props: Parameters<typeof MetadataHead>[0]) =>
    renderToString(
      createElement(
        'html',
        null,
        createElement('head'),
        createElement('body', null, createElement('main', null, createElement(MetadataHead, props)))
      )
    )

  test('moves the same tags as the HTML renderer into the head', () => {
    const html = render({ page, site })
    const head = /<head>([\s\S]*)<\/head>/u.exec(html)?.[1] ?? ''

    expect(tagsIn(head)).toEqual(expected)

    expect(tagsIn(/<body>([\s\S]*)<\/body>/u.exec(html)?.[1] ?? '')).toEqual([])

    // React writes hrefLang, which HTML reads the same as hreflang.
    expect(head).toMatch(/hreflang="es"/iu)
  })

  test('applies the noindex policy and extra tags', () => {
    const html = render({
      extra: [{ content: 'abc', name: 'google-site-verification', tag: 'meta' }],
      noindexPolicy: 'minimal',
      page: hidden,
      site
    })

    expect(html).not.toContain('og:title')

    expect(html).toContain('name="robots"')

    expect(tagsIn(html)).toContain('meta content=abc name=google-site-verification')
  })
})

describe('Unhead', () => {
  test('renders the same tags as the HTML renderer', () => {
    const head = createHead()

    head.push(toUnhead(page, site))

    expect(tagsIn(head.render().headTags)).toEqual(expected)
  })

  test('applies the noindex policy', () => {
    const input = toUnhead(hidden, site, { noindexPolicy: 'minimal' })

    expect(input.title).toBe('Home — Example')

    expect(input.meta.some(tag => 'property' in tag)).toBe(false)

    expect(input.link.map(tag => tag.rel)).toEqual(['icon', 'icon', 'apple-touch-icon'])
  })
})

describe('Vite', () => {
  const roots: string[] = []

  afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })))
  })

  const project = async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'santi-og-vite-'))

    roots.push(root)

    const template = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width"><title>Template</title></head><body>${body}</body></html>`

    await mkdir(path.join(root, 'about'))

    await writeFile(path.join(root, 'index.html'), template('<h1>Home</h1>'))

    await writeFile(path.join(root, 'about/index.html'), template('<h1>About</h1>'))

    await writeFile(
      path.join(root, 'og.config.mjs'),
      `export default {
      cards: [{ data: 'Home', output: 'index.svg' }],
      renderer: title => '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><title>' + title + '</title></svg>'
    }`
    )

    return root
  }

  const run = (root: string, options: OgViteOptions) =>
    build({
      build: {
        rolldownOptions: { input: { about: path.join(root, 'about/index.html'), main: path.join(root, 'index.html') } }
      },
      configFile: false,
      logLevel: 'silent',
      plugins: [og(options)],
      root
    })

  const pages = (route: string) =>
    route === '/'
      ? definePageMetadata({ ...page, image: { alt: 'Home card', height: 630, output: 'index.svg', width: 1200 } })
      : definePageMetadata({ ...hidden, pathname: route, title: 'About' })

  test('generates images, writes metadata into HTML entries and audits the build', async () => {
    const root = await project()

    await run(root, {
      audit: { siteUrl: 'https://example.com' },
      head: { page: pages, site: { ...site, icons: false, jsonLd: true } }
    })

    const home = await readFile(path.join(root, 'dist/index.html'), 'utf8')

    expect(await readFile(path.join(root, 'dist/og/index.svg'), 'utf8')).toContain('<title>Home</title>')

    expect(home).not.toContain('Template')

    expect(home).toContain('<title>Home — Example</title>')

    expect(home).toContain('<script type="application/ld+json">{"@context":"https://schema.org"')

    expect(home).toContain('<meta property="og:image" content="https://example.com/og/index.svg">')

    await expect(readFile(path.join(root, 'dist/about/index.html'), 'utf8')).resolves.toContain(
      '<title>About — Example</title>'
    )
  })

  test('fails the build when the audit finds errors, unless the audit is off', async () => {
    const root = await project()
    const failing = run(root, { head: { page: () => undefined, site } })

    await expect(failing).rejects.toThrow(/Audited 2 page\(s\): \d+ error/u)

    await expect(run(root, { audit: false, generate: false })).resolves.toBeDefined()
  })

  test('maps HTML files to the routes the build audit reads', () => {
    expect(['/index.html', 'about/index.html', '/blog/post.html'].map(htmlRoute)).toEqual([
      '/',
      '/about/',
      '/blog/post.html'
    ])
  })

  test('passes its own audit for HTML entries outside index.html', async () => {
    const root = await project()

    await writeFile(
      path.join(root, 'contact.html'),
      (await readFile(path.join(root, 'index.html'), 'utf8')).replace('Home', 'Contact')
    )

    const routes: string[] = []

    const contactPage = (route: string) => {
      routes.push(route)

      return route === '/contact.html'
        ? definePageMetadata({ ...hidden, pathname: route, title: 'Contact' })
        : pages(route)
    }

    await build({
      build: {
        rolldownOptions: {
          input: {
            about: path.join(root, 'about/index.html'),
            contact: path.join(root, 'contact.html'),
            main: path.join(root, 'index.html')
          }
        }
      },
      configFile: false,
      logLevel: 'silent',
      plugins: [
        og({ audit: { siteUrl: 'https://example.com' }, head: { page: contactPage, site: { ...site, icons: false } } })
      ],
      root
    })

    expect(routes).toContain('/contact.html')

    await expect(readFile(path.join(root, 'dist/contact.html'), 'utf8')).resolves.toContain(
      '<link rel="canonical" href="https://example.com/contact.html">'
    )
  })

  test('replaces only the template tags that the page metadata defines', () => {
    const plugin = og({ head: { page: () => page, site: { ...site, icons: true } } })
    const transform = (html: string) => plugin.transformIndexHtml.handler(html, { path: '/index.html' })

    const html = transform(`<!doctype html><html><head>
      <meta charset="utf-8">
      <meta name="description" content="Vite app">
      <link rel="icon" href="/vite.svg">
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">
    </head><body><svg><title>Logo</title></svg></body></html>`)

    expect(html).toContain('<svg><title>Logo</title></svg>')

    expect(html).toContain('<title>Home — Example</title>')

    expect(html).not.toContain('Vite app')

    expect(html).not.toContain('/vite.svg')

    expect(html).toContain('<meta charset="utf-8">')

    expect(html).toContain('href="/feed.xml"')

    expect(tagsIn(/<head>([\s\S]*)<\/head>/u.exec(html)?.[1] ?? '').filter(tag => !tag.includes('feed.xml'))).toEqual(
      expected
    )
  })

  test('replaces the template JSON-LD when the page has its own', () => {
    const transform = (jsonLd: boolean) =>
      og({ head: { page: () => page, site: { ...site, jsonLd } } }).transformIndexHtml.handler(
        `<!doctype html><html><head>
        <script type="application/ld+json">{"@type":"WebSite"}</script>
        <script type="module" src="/main.js"></script>
      </head><body></body></html>`,
        { path: '/index.html' }
      )

    const scripts = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">/gu)].length

    expect(scripts(transform(true))).toBe(1)

    expect(transform(true)).not.toContain('{"@type":"WebSite"}')

    expect(transform(true)).toContain('src="/main.js"')

    expect(transform(false)).toContain('{"@type":"WebSite"}')
  })

  test('audits every build, including watch rebuilds', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'santi-og-vite-'))

    roots.push(root)

    await mkdir(path.join(root, 'dist'))

    const plugin = og({ generate: false })
    const logger = { error: () => undefined, info: () => undefined, warn: () => undefined }

    plugin.configResolved({ build: { outDir: 'dist' }, command: 'build', logger, root })

    for (let build = 0; build < 2; build += 1) {
      await plugin.buildStart()

      // An empty build fails the audit, so each rejection shows that the build was audited.
      await expect(plugin.closeBundle.handler.call({})).rejects.toThrow()
    }
  })

  test('names the HTML entry that has no head', () => {
    const plugin = og({ head: { page: () => page, site } })

    expect(() => plugin.transformIndexHtml.handler('<p>No head</p>', { path: '/landing.html' })).toThrow(
      'Cannot add metadata to /landing.html, because it has no <head> element.'
    )
  })

  test('has the shape of a Vite plugin', () => {
    const plugin: Plugin = og()

    expect(plugin.name).toBe('@santi020k/og')
  })
})

describe('browser bundles', () => {
  /** Follow relative imports from an entry and collect every package it needs. */
  const packagesUsedBy = async (entry: string): Promise<string[]> => {
    const seen = new Set<string>()
    const packages = new Set<string>()
    const pending = [path.resolve('src', entry)]

    for (let file = pending.pop(); file; file = pending.pop()) {
      if (seen.has(file)) continue

      seen.add(file)

      const source = await readFile(file, 'utf8')

      // Type-only imports disappear from the bundle.
      for (const [, specifier = ''] of source.matchAll(/^(?:import|export)(?!\s+type\b)[^'"]*?from\s*'([^']+)'/gmu)) {
        if (specifier.startsWith('.'))
          pending.push(path.resolve(path.dirname(file), specifier.replace(/\.js$/u, '.ts')))
        else packages.add(specifier)
      }
    }

    return [...packages].sort()
  }

  test.each([
    ['react.ts', ['react']],
    ['metadata-unhead.ts', []],
    ['metadata-html.ts', []],
    ['metadata-jsonld.ts', []],
    ['metadata-next.ts', []],
    ['metadata.ts', []],
    ['schema.ts', []],
    ['site.ts', []]
  ])('%s runs in the browser without Node.js modules', async (entry, packages) => {
    expect(await packagesUsedBy(entry)).toEqual(packages)
  })
})
