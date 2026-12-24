import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createHead } from 'unhead/server'
import { describe, expect, test } from 'vitest'

import { parseHtml } from '../src/html.js'
import { definePageMetadata, type SiteMetadataOptions } from '../src/metadata.js'
import { renderJsonLdScript } from '../src/metadata-html.js'
import {
  createJsonLd,
  type JsonLdDocument,
  type JsonLdNode,
  selectJsonLd,
  serializeJsonLd
} from '../src/metadata-jsonld.js'
import { toUnhead } from '../src/metadata-unhead.js'
import { JsonLd, MetadataHead } from '../src/react.js'
import { defineSite } from '../src/site.js'

const site: SiteMetadataOptions = {
  jsonLd: {
    publisher: {
      logo: '/logo.png',
      name: 'Example',
      sameAs: ['https://github.com/example']
    }
  },
  locale: 'en_US',
  siteName: 'Example',
  siteUrl: 'https://example.com'
}

const home = definePageMetadata({
  description: 'The home page of the example site.',
  image: { alt: 'Example card', output: 'index.webp' },
  pathname: '/',
  title: 'Home'
})

const post = definePageMetadata({
  article: {
    authors: ['Ada Lovelace', 'https://example.com/people/grace/'],
    modifiedTime: '2026-02-01',
    publishedTime: new Date('2026-01-15T10:00:00Z'),
    section: 'Guides',
    tags: ['metadata', 'seo']
  },
  description: 'How the example site writes structured data.',
  jsonLd: {
    articleType: 'BlogPosting',
    breadcrumbs: [{ href: '/', name: 'Home' }, { href: '/blog/', name: 'Blog' }, { name: 'Structured data' }],
    nodes: [{ '@type': 'FAQPage', mainEntity: [] }]
  },
  pathname: '/blog/structured-data/',
  title: 'Structured data'
})

const types = (document: JsonLdDocument): unknown[] => document['@graph'].map(node => node['@type'])

/** Parse rendered output the way the audit and inspector read it. */
const readBack = (html: string) => {
  const parsed = parseHtml(`<html><head>${html}</head></html>`)

  return { invalid: parsed.invalidSchemas, problems: parsed.schemaProblems, types: parsed.schemaTypes }
}

describe('createJsonLd', () => {
  test('describes the website, publisher and page', () => {
    const document = createJsonLd(home, site)

    expect(document['@context']).toBe('https://schema.org')

    expect(types(document)).toEqual(['WebSite', 'Organization', 'WebPage'])

    expect(document['@graph'][0]).toEqual({
      '@id': 'https://example.com/#website',
      '@type': 'WebSite',
      inLanguage: 'en-US',
      name: 'Example',
      publisher: { '@id': 'https://example.com/#publisher', '@type': 'Organization' },
      url: 'https://example.com/'
    })

    expect(document['@graph'][1]).toMatchObject({
      logo: { '@type': 'ImageObject', url: 'https://example.com/logo.png' },
      sameAs: ['https://github.com/example'],
      url: 'https://example.com/'
    })

    expect(document['@graph'][2]).toMatchObject({
      '@id': 'https://example.com/#webpage',
      isPartOf: { '@id': 'https://example.com/#website' },
      primaryImageOfPage: {
        caption: 'Example card',
        height: 630,
        url: 'https://example.com/og/index.webp',
        width: 1200
      },
      url: 'https://example.com/'
    })
  })

  test('adds an article, breadcrumbs and extra nodes', () => {
    const document = createJsonLd(post, site)
    const [, , page, article, breadcrumbs] = document['@graph']

    expect(types(document)).toEqual(['WebSite', 'Organization', 'WebPage', 'BlogPosting', 'BreadcrumbList', 'FAQPage'])

    expect(page).toMatchObject({
      breadcrumb: { '@id': 'https://example.com/blog/structured-data/#breadcrumb' },
      dateModified: '2026-02-01T00:00:00.000Z',
      datePublished: '2026-01-15T10:00:00.000Z'
    })

    expect(article).toMatchObject({
      articleSection: 'Guides',
      author: [
        { '@type': 'Person', name: 'Ada Lovelace' },
        { '@type': 'Person', url: 'https://example.com/people/grace/' }
      ],
      headline: 'Structured data',
      keywords: ['metadata', 'seo'],
      mainEntityOfPage: { '@id': 'https://example.com/blog/structured-data/#webpage' },
      publisher: { '@id': 'https://example.com/#publisher' }
    })

    expect(breadcrumbs?.itemListElement).toEqual([
      { '@type': 'ListItem', item: 'https://example.com/', name: 'Home', position: 1 },
      { '@type': 'ListItem', item: 'https://example.com/blog/', name: 'Blog', position: 2 },
      { '@type': 'ListItem', item: 'https://example.com/blog/structured-data/', name: 'Structured data', position: 3 }
    ])
  })

  test('uses a Person publisher image and the profile page type', () => {
    const document = createJsonLd(definePageMetadata({ ...home, pathname: '/about/', type: 'profile' }), {
      ...site,
      jsonLd: { publisher: { logo: '/me.png', name: 'Ada', type: 'Person' } }
    })

    expect(types(document)).toEqual(['WebSite', 'Person', 'ProfilePage'])

    expect(document['@graph'][1]).toHaveProperty('image.url', 'https://example.com/me.png')
  })

  test('rejects nodes without a type, unsafe URLs and invalid dates', () => {
    expect(() => createJsonLd({ ...home, jsonLd: { nodes: [{ '@type': ' ', name: 'x' }] } }, site)).toThrow(
      'jsonLd.nodes[0] needs an @type'
    )

    // Untyped configs can leave @type out entirely.
    const untyped: unknown = { name: 'x' }

    expect(() => createJsonLd({ ...home, jsonLd: { nodes: [untyped as JsonLdNode] } }, site)).toThrow(
      'jsonLd.nodes[0] needs an @type'
    )

    expect(() =>
      createJsonLd({ ...home, jsonLd: { breadcrumbs: [{ href: 'javascript:alert(1)', name: 'x' }] } }, site)
    ).toThrow('jsonLd.breadcrumbs[0].href must be an http or https URL')

    expect(() => createJsonLd({ ...post, article: { publishedTime: 'soon' } }, site)).toThrow('article.publishedTime')
  })
})

describe('selectJsonLd', () => {
  const plain = { siteUrl: 'https://example.com' }

  test('follows the site and page settings and the noindex policy', () => {
    expect(selectJsonLd(home, plain)).toBeUndefined()

    expect(selectJsonLd(home, site)).toBeDefined()

    expect(selectJsonLd({ ...home, jsonLd: false }, site)).toBeUndefined()

    expect(selectJsonLd(post, plain)).toBeDefined()

    const hidden = { ...home, robots: { index: false } }

    expect(selectJsonLd(hidden, site)).toBeDefined()

    expect(selectJsonLd(hidden, site, { noindexPolicy: 'minimal' })).toBeUndefined()
  })
})

describe('rendering', () => {
  test('escapes characters that could close the script', () => {
    const document = createJsonLd({ ...home, description: 'Ends </script><img src=x onerror=alert(1)> & more' }, site)
    const json = serializeJsonLd(document)

    expect(json).not.toMatch(/[<>]/u)

    expect(JSON.parse(json)).toEqual(document)
  })

  test('produces JSON-LD the audit reads as complete', () => {
    expect(readBack(renderJsonLdScript(createJsonLd(post, site)))).toEqual({
      invalid: 0,
      problems: [],
      types: [
        'BlogPosting',
        'BreadcrumbList',
        'FAQPage',
        'ImageObject',
        'ListItem',
        'Organization',
        'Person',
        'WebPage',
        'WebSite'
      ]
    })
  })

  test('adds the script to defineSite, React and Unhead output', () => {
    const expected = renderJsonLdScript(createJsonLd(home, site))
    const defined = defineSite(site)

    expect(defined.html(home)).toContain(expected)

    expect(defined.jsonLd(home)).toEqual(createJsonLd(home, site))

    expect(defineSite({ siteUrl: 'https://example.com' }).html(home)).not.toContain('ld+json')

    expect(renderToString(createElement(MetadataHead, { page: home, site }))).toContain(expected)

    expect(renderToString(createElement(JsonLd, { page: home, site: { siteUrl: 'https://example.com' } }))).toContain(
      '"@type":"WebPage"'
    )

    const head = createHead()

    head.push(toUnhead(home, site))

    expect(head.render().headTags).toContain(expected)

    expect(toUnhead(home, { siteUrl: 'https://example.com' })).not.toHaveProperty('script')
  })
})
