import { describe, expect, test } from 'vitest'

import {
  createRouteManifest,
  getRouteManifestImage,
  getRouteManifestRoute,
  parseRouteManifest,
  serializeRouteManifest
} from '../src/index.js'

const image = { format: 'webp', height: 630, output: 'page.webp', primary: true, width: 1200 }
const route = { images: [image], pathname: '/docs/' }
const imported = { generatorVersion: '1.2.2', routes: { '/docs/': route }, version: 1 }

describe('route manifest reader', () => {
  test('round trips the published shape, multiple primary formats and named aliases', () => {
    const generated = createRouteManifest(
      [
        {
          aliases: ['legacy.webp', 'alternate.webp'],
          data: {},
          formatAliases: { png: [{ directory: 'docs', output: 'share.png' }] },
          formats: ['png'],
          output: 'page.webp',
          route: {
            alt: 'Page card',
            description: 'An example.',
            pathname: '/docs/',
            schemaTypes: ['WebPage'],
            title: 'Docs'
          }
        }
      ],
      {
        routeManifest: { cacheBust: true, publicPaths: { docs: '/docs' } }
      },
      {
        imageVersions: {
          'alternate.webp': 'ffffff0123456789',
          'docs:share.png': '0123456789abcdef',
          'legacy.webp': 'abcdef0123456789',
          'page.png': '0123456789abcdef',
          'page.webp': 'abcdef0123456789'
        }
      }
    )

    const serialized = serializeRouteManifest(generated)
    const value: unknown = JSON.parse(serialized)
    const parsed = parseRouteManifest(value)

    expect(serializeRouteManifest(parsed)).toEqual(serialized)

    expect(getRouteManifestRoute(parsed, 'docs?preview=1#section')).toBe(parsed.routes['/docs/'])

    expect(getRouteManifestRoute(parsed, '/docs')?.alt).toBe('Page card')

    expect(getRouteManifestImage(parsed, '/docs')?.url).toBe('/og/page.webp?v=abcdef012345')

    expect(getRouteManifestImage(parsed, '/docs/', { format: 'png' })?.output).toBe('page.png')

    expect(getRouteManifestImage(parsed, '/docs/', { primary: false })?.output).toBe('legacy.webp')

    expect(getRouteManifestImage(parsed, '/docs', { format: 'webp', primary: false })?.output).toBe('legacy.webp')

    expect(getRouteManifestImage(parsed, '/docs/', { format: 'png', primary: false })?.url).toBe(
      '/docs/share.png?v=0123456789ab'
    )

    expect(getRouteManifestImage(parsed, '/docs/', { format: 'avif' })).toBeUndefined()
  })

  test('indexes published paths independently from raw keys and avoids scans on misses', () => {
    const parsed = parseRouteManifest({ ...imported, routes: { article: route, home: { ...route, pathname: '/' } } })

    expect(Object.keys(parsed.routes)).toEqual(['article', 'home'])

    Object.defineProperty(parsed.routes, 'home', {
      get() {
        throw new Error('Lookups should use the parsed index.')
      }
    })

    expect(getRouteManifestRoute(parsed, 'docs')).toEqual(route)

    expect(getRouteManifestImage(parsed, '/#top')).toEqual(image)

    expect(getRouteManifestRoute(parsed, 'article')).toBeUndefined()

    expect(getRouteManifestImage(parsed, 'constructor')).toBeUndefined()
  })

  test('rejects ambiguous normalized pathnames even when route keys are unrelated', () => {
    const routes = { first: route, second: { ...route, pathname: 'docs?preview=1' } }

    expect(() => parseRouteManifest({ ...imported, routes })).toThrow(
      'Duplicate OG route: docs?preview=1 resolves to the same path as /docs/.'
    )
  })

  test('keeps named destinations without a public URL', () => {
    const generated = createRouteManifest([
      {
        data: {},
        output: 'docs.webp',
        outputDirectory: 'docs',
        route: { pathname: '/docs/' }
      }
    ])

    const parsed = parseRouteManifest(generated)

    expect(getRouteManifestImage(parsed, '/docs')).toEqual({ ...image, directory: 'docs', output: 'docs.webp' })
  })

  test('rejects invalid routes and dimensions before generation emits an unreadable manifest', () => {
    const card = { data: {}, output: 'docs.webp', route: { pathname: '/docs/' } }

    expect(() => createRouteManifest([{ ...card, route: { pathname: ' ' } }])).toThrow('pathname')

    expect(() => createRouteManifest([{ ...card, route: { pathname: '?query' } }])).toThrow('pathname')

    expect(() => createRouteManifest([card], { height: 0 })).toThrow('height')

    expect(() => createRouteManifest([{ ...card, width: 12.5 }])).toThrow('width')
  })

  test.each([
    [null, 'version 1'],
    [{ ...imported, version: 2 }, 'version 1'],
    [{ ...imported, generatorVersion: '' }, 'generatorVersion'],
    [{ ...imported, routes: [] }, 'routes'],
    [{ ...imported, routes: { '/': { ...route, pathname: 1 } } }, 'pathname'],
    [{ ...imported, routes: { '/': { ...route, title: 1 } } }, 'title'],
    [{ ...imported, routes: { '/': { ...route, alt: false } } }, 'alt'],
    [{ ...imported, routes: { '/': { ...route, description: null } } }, 'description'],
    [{ ...imported, routes: { '/': { ...route, schemaTypes: [1] } } }, 'schemaTypes'],
    [{ ...imported, routes: { '/': { ...route, images: [] } } }, 'images']
  ] as const)('reports malformed manifest fields in case %#', (value, field) => {
    expect(() => parseRouteManifest(value)).toThrow(field)
  })

  test.each([
    { format: 'unknown' },
    { height: -1 },
    { width: 1.5 },
    { output: '' },
    { output: 'card.txt' },
    { format: 'png' },
    { primary: 1 },
    { directory: false },
    { version: 42 },
    { url: null }
  ])('reports the route and image index for invalid image %o', overrides => {
    const routes = { '/docs/': { ...route, images: [image, { ...image, ...overrides }] } }

    expect(() => parseRouteManifest({ ...imported, routes })).toThrow('routes["/docs/"].images[1]')
  })
})
