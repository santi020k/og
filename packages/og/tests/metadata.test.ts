import { describe, expect, it as test } from 'vitest'

import {
  createMetaTags,
  createPageCard,
  definePageMetadata,
  type PageMetadata,
  resolvePageMetadata,
  type SiteMetadataOptions
} from '../src/metadata.js'
import { renderMetaTags } from '../src/metadata-html.js'
import { toNextMetadata, toNextViewport } from '../src/metadata-next.js'

const site: SiteMetadataOptions = {
  locale: 'en_GB',
  publicImagePath: '/social/',
  siteName: 'Example',
  siteUrl: 'https://example.com/base/',
  titleTemplate: '%s — Example',
  twitter: { site: '@example' }
}

const article = definePageMetadata({
  alternateLocales: ['es_ES'],
  article: {
    authors: ['Ada Lovelace'],
    modifiedTime: '2026-08-22T12:00:00-05:00',
    publishedTime: new Date('2026-08-20T14:00:00Z'),
    section: 'Engineering',
    tags: ['metadata', 'open graph']
  },
  description: 'One definition for the image and every social metadata format.',
  image: {
    alt: 'A diagram showing one page definition feeding several metadata formats',
    height: 630,
    output: 'articles/portable.webp',
    width: 1200
  },
  keywords: ['open graph', 'metadata'],
  pathname: '/articles/portable?ref=canonical#overview',
  title: 'Portable metadata',
  twitter: { creator: '@author' }
})

describe('portable metadata', () => {
  test('resolves canonical and image URLs with safe defaults', () => {
    const metadata = resolvePageMetadata(article, site)

    expect(metadata).toMatchObject({
      canonical: 'https://example.com/articles/portable?ref=canonical',
      image: {
        height: 630,
        type: 'image/webp',
        url: 'https://example.com/social/articles/portable.webp',
        width: 1200
      },
      locale: 'en_GB',
      siteName: 'Example',
      title: 'Portable metadata — Example',
      twitter: {
        card: 'summary_large_image',
        creator: '@author',
        site: '@example'
      },
      type: 'article'
    })

    expect(metadata.robots).toEqual({
      follow: true,
      index: true,
      maxImagePreview: 'large',
      maxSnippet: -1,
      maxVideoPreview: -1
    })
  })

  test('creates complete Open Graph, article, and X metadata descriptors', () => {
    const tags = createMetaTags(article, site)

    expect(tags).toContainEqual({
      content: 'https://example.com/social/articles/portable.webp',
      property: 'og:image:secure_url',
      tag: 'meta'
    })

    expect(tags).toContainEqual({
      content: '2026-08-20T14:00:00.000Z',
      property: 'article:published_time',
      tag: 'meta'
    })

    expect(tags).toContainEqual({ content: '@author', name: 'twitter:creator', tag: 'meta' })

    expect(tags).toContainEqual({ content: 'es_ES', property: 'og:locale:alternate', tag: 'meta' })
  })

  test('separates document and manifest text from social tags and default card data', () => {
    const page = {
      ...article,
      socialDescription: 'Social summary',
      socialTitle: 'Share this'
    }

    const social = { description: page.socialDescription, title: page.socialTitle }
    const tags = createMetaTags(page, site)

    expect(renderMetaTags(tags)).toContain('<title>Portable metadata — Example</title>')

    expect(tags).toContainEqual({ content: page.description, name: 'description', tag: 'meta' })

    for (const field of ['description', 'title'] as const) {
      expect(tags).toContainEqual({ content: social[field], property: `og:${field}`, tag: 'meta' })

      expect(tags).toContainEqual({ content: social[field], name: `twitter:${field}`, tag: 'meta' })
    }

    expect(toNextMetadata(page, site)).toMatchObject({
      description: page.description,
      openGraph: social,
      title: 'Portable metadata — Example',
      twitter: social
    })

    expect(createPageCard(page)).toMatchObject({
      data: social,
      route: { description: article.description, title: article.title }
    })

    expect(toNextMetadata({ ...article, socialDescription: 'Short' }, site).twitter.title).toBe(
      'Portable metadata — Example'
    )

    expect(() => definePageMetadata({ ...article, socialTitle: ' ' })).toThrow('socialTitle')

    expect(() => definePageMetadata({ ...article, socialDescription: '' })).toThrow('socialDescription')
  })

  test('renders escaped HTML for framework-free templates', () => {
    const page = definePageMetadata({
      description: 'Design & build <safely>',
      image: { alt: 'A "safe" card', output: 'safe.png' },
      pathname: '/safe',
      title: 'Docs <Guide>'
    })

    const html = renderMetaTags(
      createMetaTags(page, {
        siteUrl: 'https://example.com'
      })
    )

    expect(html).toContain('<title>Docs &lt;Guide&gt;</title>')

    expect(html).toContain('content="Design &amp; build &lt;safely&gt;"')

    expect(html).toContain('content="A &quot;safe&quot; card"')
  })

  test('creates a card from the same definition with explicit renderer mapping', () => {
    const card = createPageCard(article, {
      data: page => ({
        badge: 'Guide',
        description: page.description,
        title: page.title,
        variant: 'docs' as const
      }),
      sources: ['content/article.md']
    })

    expect(card).toEqual({
      data: {
        badge: 'Guide',
        description: article.description,
        title: article.title,
        variant: 'docs'
      },
      height: 630,
      output: 'articles/portable.webp',
      route: {
        alt: 'A diagram showing one page definition feeding several metadata formats',
        description: 'One definition for the image and every social metadata format.',
        pathname: '/articles/portable',
        title: 'Portable metadata'
      },
      sources: ['content/article.md'],
      width: 1200
    })

    expect(
      createPageCard({
        description: 'Home description',
        pathname: '/',
        title: 'Home'
      })
    ).toEqual({
      data: { description: 'Home description', title: 'Home' },
      output: 'index.webp',
      route: { description: 'Home description', pathname: '/', title: 'Home' }
    })
  })

  test('converts the shared definition to Next.js Metadata API fields', () => {
    const metadata = toNextMetadata(article, site)

    expect(metadata.metadataBase).toEqual(new URL('https://example.com/base/'))

    expect(metadata.alternates.canonical).toBe('https://example.com/articles/portable?ref=canonical')

    expect(metadata.other?.['twitter:url']).toBe(metadata.alternates.canonical)

    expect(metadata.openGraph).toMatchObject({
      authors: ['Ada Lovelace'],
      images: [
        {
          alt: article.image.alt,
          height: 630,
          type: 'image/webp',
          url: 'https://example.com/social/articles/portable.webp',
          width: 1200
        }
      ],
      publishedTime: '2026-08-20T14:00:00.000Z',
      type: 'article'
    })

    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      creator: '@author',
      site: '@example'
    })

    expect(metadata.robots).toEqual({
      follow: true,
      index: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1
    })
  })

  test('links generated icons, a manifest and browser colors in HTML and Next.js', () => {
    const options: SiteMetadataOptions = {
      colorScheme: 'light dark',
      icons: { publicPath: '/base/' },
      manifest: true,
      siteUrl: 'https://example.com',
      themeColor: { dark: '#000000', light: '#ffffff' }
    }

    const html = renderMetaTags(createMetaTags(article, options))
    const metadata = toNextMetadata(article, options)

    for (const tag of [
      '<link rel="icon" href="/base/favicon.ico" sizes="16x16 32x32 48x48">',
      '<link rel="icon" href="/base/favicon.svg" sizes="any" type="image/svg+xml">',
      '<link rel="apple-touch-icon" href="/base/apple-touch-icon.png" sizes="180x180">',
      '<link rel="manifest" href="/base/site.webmanifest">',
      '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">',
      '<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">',
      '<meta name="color-scheme" content="light dark">'
    ])
      expect(html).toContain(tag)

    expect(metadata.icons).toEqual({
      apple: [{ sizes: '180x180', url: '/base/apple-touch-icon.png' }],
      icon: [
        { sizes: '16x16 32x32 48x48', url: '/base/favicon.ico' },
        { sizes: 'any', type: 'image/svg+xml', url: '/base/favicon.svg' }
      ]
    })

    expect(metadata.manifest).toBe('/base/site.webmanifest')

    expect(toNextViewport(options)).toEqual({
      colorScheme: 'light dark',
      themeColor: [
        { color: '#ffffff', media: '(prefers-color-scheme: light)' },
        { color: '#000000', media: '(prefers-color-scheme: dark)' }
      ]
    })
  })

  test('accepts custom icons, adds nothing by default and rejects invalid values', () => {
    const tags = (options: Partial<SiteMetadataOptions>) =>
      createMetaTags(article, { ...site, ...options }).flatMap(tag =>
        tag.tag === 'link' && tag.rel !== 'canonical' ? [tag.href] : []
      )

    expect(tags({})).toEqual([])

    expect(tags({ icons: true })).toEqual(['/favicon.ico', '/favicon.svg', '/apple-touch-icon.png'])

    expect(tags({ icons: { publicPath: 'https://cdn.example/app/' } })[0]).toBe('https://cdn.example/app/favicon.ico')

    expect(tags({ icons: { icon: [{ href: '/logo.svg' }] }, manifest: '/app.json' })).toEqual([
      '/logo.svg',
      '/app.json'
    ])

    expect(() => tags({ icons: { apple: [{ href: ' ' }] } })).toThrow('href')

    expect(() => tags({ themeColor: 'var(--brand)' })).toThrow('themeColor')

    expect(toNextViewport(site)).toEqual({})
  })

  test('uses summary cards without images and honors robots overrides', () => {
    const metadata = resolvePageMetadata(
      {
        description: 'Private page',
        pathname: '/private',
        robots: { follow: false, index: false },
        title: 'Private'
      },
      { siteUrl: 'http://localhost:3000' }
    )

    expect(metadata.twitter.card).toBe('summary')

    expect(metadata.robots).toMatchObject({ follow: false, index: false })

    expect(
      createMetaTags(
        {
          description: 'Private page',
          image: { alt: 'Preview', url: 'http://localhost:3000/preview.png' },
          pathname: '/private',
          title: 'Private'
        },
        { siteUrl: 'http://localhost:3000' }
      )
    ).not.toContainEqual(
      expect.objectContaining({
        property: 'og:image:secure_url'
      })
    )
  })

  test.each([
    [{ description: '', pathname: '/', title: 'Title' }, site, 'description must not be empty'],
    [{ description: 'Description', pathname: '/', title: '' }, site, 'title must not be empty'],
    [
      { description: 'Description', pathname: '/', title: 'Title' },
      {
        siteUrl: 'file:///tmp/site'
      },
      'siteUrl must be an http or https URL'
    ],
    [
      { description: 'Description', image: { alt: 'Card', width: 0 }, pathname: '/', title: 'Title' },
      {
        siteUrl: 'https://example.com'
      },
      'image.width must be a positive integer'
    ],
    [
      {
        article: {},
        description: 'Description',
        pathname: '/',
        title: 'Title',
        type: 'website'
      },
      site,
      'article metadata requires the Open Graph article type'
    ]
  ] satisfies readonly [PageMetadata, SiteMetadataOptions, string][])(
    'rejects invalid metadata %#',
    (page, options, message) => {
      expect(() => resolvePageMetadata(page, options)).toThrow(message)
    }
  )
})
