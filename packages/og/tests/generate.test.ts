import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it as test, vi } from 'vitest'

import packageManifest from '../package.json' with { type: 'json' }
import { compare } from '../src/compare.js'
import {
  createCards,
  createEncodedRenderer,
  createPathCards,
  fromLegacyCards,
  pathnameOutput,
  relativeOutput
} from '../src/composition.js'
import { generate } from '../src/generate.js'
import type { OgCard, OgConfig, OgRenderer } from '../src/types.js'

interface CardData {
  title: string
}

const directories: string[] = []

const createRoot = async (): Promise<string> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'santi-og-'))

  directories.push(directory)

  return directory
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { force: true, recursive: true })))
})

describe('generate', () => {
  test('adapts legacy specs, encoded renderers, and absolute outputs', async () => {
    const outputDirectory = '/project/public/og'
    const cards = fromLegacyCards([{ outFile: 'index.svg', props: { title: 'Legacy' } }])
    const renderer = createEncodedRenderer<CardData>(data => `<svg>${data.title}</svg>`)

    expect(cards).toEqual([{ data: { title: 'Legacy' }, output: 'index.svg' }])

    expect(relativeOutput(outputDirectory, '/project/public/og/pages/index.svg')).toBe('pages/index.svg')

    expect(
      await renderer(cards[0]?.data ?? { title: '' }, {
        format: 'svg',
        height: 630,
        outputPath: '/tmp/index.svg',
        root: '/tmp',
        width: 1200
      })
    ).toBe('<svg>Legacy</svg>')
  })

  test('maps URL pathnames to portable card outputs', () => {
    expect(pathnameOutput('/docs/getting started/', { extension: '.png' })).toBe('docs--getting~20started.png')

    expect(
      createPathCards(
        [
          { data: { title: 'Home' }, pathname: '/' },
          { data: { title: 'API' }, pathname: '/docs/api' }
        ],
        { directory: 'pages' }
      )
    ).toEqual([
      { data: { title: 'Home' }, output: 'pages/index.webp', route: { pathname: '/' } },
      { data: { title: 'API' }, output: 'pages/docs--api.webp', route: { pathname: '/docs/api' } }
    ])
  })

  test('writes and checks a deterministic route manifest', async () => {
    const root = await createRoot()

    const config: OgConfig<CardData> = {
      cards: createPathCards([
        { data: { title: 'Home' }, pathname: '/' },
        { data: { title: 'Docs' }, pathname: '/docs' }
      ]),
      renderer: data => `<svg>${data.title}</svg>`,
      root,
      routeManifest: true
    }

    await generate(config)

    const manifestPath = path.join(root, 'public/og/manifest.json')

    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
      routes: Record<string, { images: { url?: string }[] }>
    }

    expect(Object.keys(manifest.routes)).toEqual(['/', '/docs'])

    expect(manifest.routes['/']?.images[0]?.url).toBe('/og/index.webp')

    expect((await generate(config, { check: true })).stale).toEqual([])

    await writeFile(manifestPath, '{}\n')

    expect((await generate(config, { check: true })).stale).toContain('public/og/manifest.json')
  })

  test('versions public route images from the complete generation fingerprint', async () => {
    const root = await createRoot()
    const source = path.join(root, 'brand.txt')

    const config: OgConfig<CardData> = {
      cache: { sources: ['brand.txt'] },
      cards: createPathCards([{ data: { title: 'Home' }, pathname: '/' }]),
      renderer: data => `<svg>${data.title}</svg>`,
      root,
      routeManifest: { cacheBust: true }
    }

    await writeFile(source, 'first brand revision')

    await generate(config)

    const manifestPath = path.join(root, 'public/og/manifest.json')

    const first = JSON.parse(await readFile(manifestPath, 'utf8')) as {
      routes: Record<string, { images: { url?: string; version?: string }[] }>
    }

    const firstImage = first.routes['/']?.images[0]

    expect(firstImage?.version).toMatch(/^[a-f\d]{12}$/u)

    if (!firstImage?.version) throw new Error('Expected a versioned primary route image.')

    expect(firstImage.url).toBe(`/og/index.webp?v=${firstImage.version}`)

    await writeFile(source, 'second brand revision')

    await generate(config)

    const second = JSON.parse(await readFile(manifestPath, 'utf8')) as typeof first
    const secondImage = second.routes['/']?.images[0]

    expect(secondImage?.version).not.toBe(firstImage.version)

    if (!secondImage?.version) throw new Error('Expected the changed route image to remain versioned.')

    expect(secondImage.url).toBe(`/og/index.webp?v=${secondImage.version}`)

    expect((await generate(config, { check: true })).stale).toEqual([])
  })

  test('maps typed catalogs and renders multiple formats with format-aware aliases', async () => {
    const root = await createRoot()

    const cards = createCards([{ slug: 'hello', title: 'Hello' }], item => ({ title: item.title }), {
      formatAliases: () => ({ png: ['social/hello.png'] }),
      formats: ['png', 'svg'],
      output: item => `${item.slug}.webp`,
      sources: item => [`content/${item.slug}.md`]
    })

    await mkdir(path.join(root, 'content'))

    await writeFile(path.join(root, 'content/hello.md'), 'Hello')

    const renderer = vi.fn<OgRenderer<CardData>>((data, context) =>
      context.format === 'svg' ? `<svg>${data.title}</svg>` : Buffer.from(`${context.format}:${data.title}`)
    )

    const result = await generate({ cards, renderer, root })

    expect(result.generated).toEqual(['hello.webp', 'hello.png', 'social/hello.png', 'hello.svg'])

    expect(renderer).toHaveBeenCalledTimes(3)

    await expect(readFile(path.join(root, 'public/og/social/hello.png'), 'utf8')).resolves.toBe('png:Hello')

    const cache: unknown = JSON.parse(await readFile(path.join(root, '.og-cache.json'), 'utf8'))

    expect(cache).toMatchObject({ generatorVersion: packageManifest.version })
  })

  test('writes cards and skips unchanged outputs using content fingerprints', async () => {
    const root = await createRoot()
    const renderer = vi.fn<OgRenderer<CardData>>(data => `<svg>${data.title}</svg>`)

    const config: OgConfig<CardData> = {
      cards: [{ data: { title: 'Hello' }, output: 'pages/index.svg' }],
      renderer,
      root
    }

    const first = await generate(config)
    const second = await generate(config)

    expect(first.generated).toEqual(['pages/index.svg'])

    expect(second.skipped).toEqual(['pages/index.svg'])

    expect(renderer).toHaveBeenCalledTimes(1)

    await expect(readFile(path.join(root, 'public/og/pages/index.svg'), 'utf8')).resolves.toBe('<svg>Hello</svg>')
  })

  test('invalidates a card when its data or declared source changes', async () => {
    const root = await createRoot()
    const source = path.join(root, 'template.svg')

    const cards: OgCard<CardData>[] = [
      {
        data: { title: 'First' },
        output: 'index.svg',
        sources: ['template.svg']
      }
    ]

    const renderer = vi.fn<OgRenderer<CardData>>(data => `<svg>${data.title}</svg>`)
    const config: OgConfig<CardData> = { cards, renderer, root }

    await writeFile(source, 'one')

    await generate(config)

    cards[0] = {
      data: { title: 'Second' },
      output: 'index.svg',
      sources: ['template.svg']
    }

    expect((await generate(config)).generated).toEqual(['index.svg'])

    await writeFile(source, 'two')

    expect((await generate(config)).generated).toEqual(['index.svg'])

    expect(renderer).toHaveBeenCalledTimes(3)
  })

  test('invalidates every card when the semantic cache key changes', async () => {
    const root = await createRoot()
    const renderer = vi.fn<OgRenderer<CardData>>(data => `<svg>${data.title}</svg>`)

    const config: OgConfig<CardData> = {
      cache: { key: 'renderer-v1' },
      cards: [{ data: { title: 'Versioned' }, output: 'index.svg' }],
      renderer,
      root
    }

    const first = await generate(config)

    config.cache = { key: 'renderer-v2' }

    const second = await generate(config)

    expect(first.cacheKey).toBe('renderer-v1')

    expect(second.cacheKey).toBe('renderer-v2')

    expect(second.generated).toEqual(['index.svg'])

    expect(renderer).toHaveBeenCalledTimes(2)
  })

  test('detects corrupted output bytes in generate and check modes', async () => {
    const root = await createRoot()
    const output = path.join(root, 'public/og/index.svg')

    const config: OgConfig<CardData> = {
      cards: [{ data: { title: 'Original' }, output: 'index.svg' }],
      renderer: data => `<svg>${data.title}</svg>`,
      root
    }

    await generate(config)

    await writeFile(output, '<svg>corrupted</svg>')

    expect((await generate(config, { check: true })).stale).toEqual(['index.svg'])

    expect((await generate(config)).generated).toEqual(['index.svg'])

    await expect(readFile(output, 'utf8')).resolves.toBe('<svg>Original</svg>')
  })

  test('expands source callbacks and glob patterns', async () => {
    const root = await createRoot()
    const sourceDirectory = path.join(root, 'covers')

    await mkdir(sourceDirectory)

    await writeFile(path.join(sourceDirectory, 'one.txt'), 'one')

    const config: OgConfig<CardData> = {
      cache: { sources: () => ['covers/*.txt'] },
      cards: [{ data: { title: 'Glob' }, output: 'index.svg' }],
      renderer: data => `<svg>${data.title}</svg>`,
      root
    }

    await generate(config)

    await writeFile(path.join(sourceDirectory, 'one.txt'), 'two')

    expect((await generate(config)).generated).toEqual(['index.svg'])
  })

  test('writes aliases and named output directories with one render', async () => {
    const root = await createRoot()
    const renderer = vi.fn<OgRenderer<CardData>>(data => `<svg>${data.title}</svg>`)

    const config: OgConfig<CardData> = {
      cards: [
        {
          aliases: ['og-image.svg', { directory: 'app', output: 'route.svg' }],
          data: { title: 'Shared' },
          output: 'og.svg'
        }
      ],
      outputDirectories: { app: 'apps/site/public' },
      renderer,
      root
    }

    const result = await generate(config)

    expect(result.generated).toEqual(['og.svg', 'og-image.svg', 'app:route.svg'])

    expect(renderer).toHaveBeenCalledOnce()

    await expect(readFile(path.join(root, 'apps/site/public/route.svg'), 'utf8')).resolves.toBe('<svg>Shared</svg>')

    const cleaned = await generate({ cards: [], clean: true, renderer, root })

    expect(cleaned.cleaned).toEqual(['app:route.svg', 'og-image.svg', 'og.svg'])

    await expect(readFile(path.join(root, 'apps/site/public/route.svg'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('copies pass-through assets and tracks them for cleanup', async () => {
    const root = await createRoot()

    await writeFile(path.join(root, 'icon.svg'), '<svg>icon</svg>')

    const assets = [{ aliases: ['icon-copy.svg'], output: 'icon.svg', source: 'icon.svg' }]

    const config: OgConfig<CardData> = {
      assets,
      cards: [],
      clean: true,
      renderer: () => '',
      root
    }

    expect((await generate(config)).generated).toEqual(['icon.svg', 'icon-copy.svg'])

    assets.splice(0)

    expect((await generate(config)).cleaned).toEqual(['icon-copy.svg', 'icon.svg'])
  })

  test('compares generated pixels without replacing the existing output', async () => {
    const root = await createRoot()

    const config: OgConfig<CardData> = {
      cards: [{ data: { title: 'Current' }, output: 'index.svg' }],
      renderer: () =>
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>',
      root
    }

    await generate(config)

    const output = path.join(root, 'public/og/index.svg')

    await writeFile(
      output,
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="blue"/></svg>'
    )

    const comparisons = await compare(config)

    expect(comparisons[0]).toMatchObject({
      output: 'index.svg',
      pixelDifference: { different: 100, total: 100 },
      status: 'changed'
    })

    await expect(readFile(output, 'utf8')).resolves.toContain('fill="blue"')
  })

  test('cleans only obsolete outputs tracked by the manifest', async () => {
    const root = await createRoot()
    const cards: OgCard<CardData>[] = [{ data: { title: 'Tracked' }, output: 'tracked.svg' }]

    const config: OgConfig<CardData> = {
      cards: () => cards,
      clean: true,
      renderer: data => `<svg>${data.title}</svg>`,
      root
    }

    await generate(config)

    await writeFile(path.join(root, 'public/og/untracked.txt'), 'keep')

    cards.splice(0)

    const result = await generate(config)

    expect(result.cleaned).toEqual(['tracked.svg'])

    await expect(readFile(path.join(root, 'public/og/untracked.txt'), 'utf8')).resolves.toBe('keep')
  })

  test('cleans removed cards at their recorded default and named bases after remapping', async () => {
    const root = await createRoot()

    const config: OgConfig<CardData> = {
      cards: [
        {
          aliases: [{ directory: 'docs', output: 'alias.svg' }],
          data: { title: 'Old' },
          output: 'card.svg'
        }
      ],
      clean: true,
      outputDirectories: { docs: 'old/docs' },
      outputDirectory: 'old',
      renderer: data => data.title,
      root
    }

    await generate(config)

    await mkdir(path.join(root, 'new/docs'), { recursive: true })

    const files = ['card.svg', 'docs/alias.svg']

    for (const file of files) await writeFile(path.join(root, 'new', file), 'untracked')

    const changed = { ...config, cards: [], outputDirectories: { docs: 'new/docs' }, outputDirectory: 'new' }
    const keys = ['card.svg', 'docs:alias.svg']

    expect((await generate(changed, { check: true })).stale).toEqual(keys)

    for (const file of files) expect(await readFile(path.join(root, 'old', file), 'utf8')).toBe('Old')

    expect((await generate(changed)).cleaned).toEqual(keys)

    for (const file of files) {
      await expect(readFile(path.join(root, 'old', file))).rejects.toMatchObject({ code: 'ENOENT' })

      expect(await readFile(path.join(root, 'new', file), 'utf8')).toBe('untracked')
    }
  })

  test.each([true, false])('records a moved destination on a cache hit or render (cached: %s)', async cached => {
    const root = await createRoot()

    const config: OgConfig<CardData> = {
      cards: [{ data: { title: 'Card' }, output: 'card.svg' }],
      clean: true,
      outputDirectory: '.',
      renderer: data => data.title,
      root
    }

    await generate(config)

    const moved = { ...config, outputDirectory: 'second' }
    const firstFile = path.join(root, 'card.svg')
    const secondFile = path.join(root, 'second/card.svg')

    await mkdir(path.join(root, 'second'))

    if (cached) await writeFile(secondFile, 'Card')

    expect((await generate(moved, { check: true })).stale).toEqual(['card.svg'])

    const result = await generate(moved)

    expect(result.cleaned).toEqual(['card.svg'])

    expect(cached ? result.skipped : result.generated).toEqual(['card.svg'])

    await expect(readFile(firstFile)).rejects.toMatchObject({ code: 'ENOENT' })

    expect((await generate(moved, { check: true })).stale).toEqual([])

    await writeFile(firstFile, 'untracked')

    expect((await generate({ ...config, cards: [] })).cleaned).toEqual(['card.svg'])

    expect(await readFile(firstFile, 'utf8')).toBe('untracked')

    await expect(readFile(secondFile)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('protects active paths when a former named output takes over the default key', async () => {
    const root = await createRoot()

    const config: OgConfig<CardData> = {
      cards: [
        { data: { title: 'Card' }, output: 'card.svg' },
        { data: { title: 'Card' }, output: 'card.svg', outputDirectory: 'docs' }
      ],
      clean: true,
      outputDirectories: { docs: 'docs' },
      renderer: data => data.title,
      root
    }

    await generate(config)

    const result = await generate({
      ...config,
      cards: [{ data: { title: 'Card' }, output: 'card.svg' }],
      outputDirectory: 'docs'
    })

    expect(result.skipped).toEqual(['card.svg'])

    expect(result.cleaned).toEqual(['card.svg'])

    expect(await readFile(path.join(root, 'docs/card.svg'), 'utf8')).toBe('Card')

    await expect(readFile(path.join(root, 'public/og/card.svg'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('keeps staged cleanup inside the staging root, even when a named directory disappears', async () => {
    const root = await createRoot()
    const stagingDirectory = await createRoot()

    const config: OgConfig<CardData> = {
      cards: [{ data: { title: 'Stage' }, output: 'card.svg', outputDirectory: 'docs' }],
      clean: true,
      outputDirectories: { docs: 'public/docs' },
      renderer: data => data.title,
      root
    }

    await generate(config)

    await generate(config, { stagingDirectory })

    const result = await generate({ ...config, cards: [], outputDirectories: {} }, { stagingDirectory })

    expect(result.cleaned).toEqual(['docs:card.svg'])

    await expect(readFile(path.join(stagingDirectory, 'named/docs/card.svg'))).rejects.toMatchObject({ code: 'ENOENT' })

    expect(await readFile(path.join(root, 'public/docs/card.svg'), 'utf8')).toBe('Stage')

    await expect(
      generate(
        {
          ...config,
          cards: [],
          outputDirectories: { '../../escape': 'public/docs' }
        },
        { stagingDirectory }
      )
    ).rejects.toThrow('must stay inside')
  })

  test('does not guess a legacy cleanup path or trust a cache path outside its root', async () => {
    const parent = await createRoot()
    const root = path.join(parent, 'site')
    const manifest = path.join(root, '.og-cache.json')
    const config = { cards: [], clean: true, outputDirectory: '.', renderer: () => '', root }

    await mkdir(root)

    await writeFile(path.join(root, 'card.svg'), 'untracked')

    await writeFile(manifest, JSON.stringify({ entries: { 'card.svg': 'legacy' }, version: 1 }))

    expect((await generate(config)).cleaned).toEqual([])

    expect(await readFile(path.join(root, 'card.svg'), 'utf8')).toBe('untracked')

    await writeFile(
      manifest,
      JSON.stringify({
        entries: { 'card.svg': { baseDirectory: '..', fingerprint: 'invalid' } },
        generatorVersion: packageManifest.version,
        version: 3
      })
    )

    await expect(generate(config)).rejects.toThrow('must stay inside')
  })

  test('refuses to follow a retired output directory replaced by a symlink', async () => {
    const root = await createRoot()
    const external = await createRoot()
    const config = { clean: true, outputDirectory: 'old', renderer: () => 'tracked', root }

    await generate({ ...config, cards: [{ data: {}, output: 'card.svg' }] })

    await rename(path.join(root, 'old'), path.join(root, 'retired'))

    await symlink(external, path.join(root, 'old'), 'junction')

    await writeFile(path.join(external, 'card.svg'), 'untracked')

    await expect(generate({ ...config, cards: [], outputDirectory: 'new' })).rejects.toThrow('symbolic link')

    expect(await readFile(path.join(external, 'card.svg'), 'utf8')).toBe('untracked')
  })

  test('keeps a former output that is now an asset source', async () => {
    const root = await createRoot()
    const config = { clean: true, outputDirectory: 'old', renderer: () => 'card', root }

    await generate({ ...config, cards: [{ data: {}, output: 'card.svg' }] })

    const moved = {
      ...config,
      assets: [{ output: 'card.svg', source: 'old/card.svg' }],
      cards: [],
      outputDirectory: 'new'
    }

    for (const cleaned of [[], []]) {
      expect((await generate(moved, { force: true })).cleaned).toEqual(cleaned)

      expect(await readFile(path.join(root, 'old/card.svg'), 'utf8')).toBe('card')

      expect(await readFile(path.join(root, 'new/card.svg'), 'utf8')).toBe('card')
    }

    expect((await generate(moved, { check: true })).stale).toEqual([])
  })

  test('leaves a former output alone once another tool has replaced it', async () => {
    const root = await createRoot()
    const file = path.join(root, 'old/card.svg')
    const config = { clean: true, renderer: () => 'card', root }

    await generate({ ...config, cards: [{ data: {}, output: 'card.svg' }], outputDirectory: 'old' })

    await writeFile(file, 'replacement')

    expect((await generate({ ...config, cards: [], outputDirectory: 'new' })).cleaned).toEqual([])

    expect(await readFile(file, 'utf8')).toBe('replacement')
  })

  test('keeps the previous card until its replacement is written', async () => {
    const root = await createRoot()
    const file = path.join(root, 'old/card.svg')
    const config = { cards: [{ data: {}, output: 'card.svg' }], clean: true, root }

    await generate({ ...config, outputDirectory: 'old', renderer: () => 'card' })

    await expect(
      generate({
        ...config,
        outputDirectory: 'new',
        renderer: () => {
          throw new Error('render failed')
        }
      })
    ).rejects.toThrow('render failed')

    expect(await readFile(file, 'utf8')).toBe('card')

    expect((await generate({ ...config, outputDirectory: 'new', renderer: () => 'card' })).cleaned).toEqual([
      'card.svg'
    ])

    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('survives renaming an output by case only', async () => {
    const root = await createRoot()
    const config = { clean: true, renderer: () => 'card', root }

    await generate({ ...config, cards: [{ data: {}, output: 'Card.svg' }] })

    await generate({ ...config, cards: [{ data: {}, output: 'card.svg' }] })

    expect(await readFile(path.join(root, 'public/og/card.svg'), 'utf8')).toBe('card')
  })

  test('keeps a former output that an asset source links to', async () => {
    const root = await createRoot()
    const config = { clean: true, renderer: () => 'card', root }

    await generate({ ...config, cards: [{ data: {}, output: 'card.svg' }], outputDirectory: 'old' })

    await symlink(path.join(root, 'old/card.svg'), path.join(root, 'source.svg'))

    const moved = {
      ...config,
      assets: [{ output: 'card.svg', source: 'source.svg' }],
      cards: [],
      outputDirectory: 'new'
    }

    expect((await generate(moved)).cleaned).toEqual([])

    expect((await generate(moved, { force: true })).generated).toEqual(['card.svg'])
  })

  test('releases former outputs whose path or parent folder changed type', async () => {
    const root = await createRoot()
    const config = { clean: true, renderer: () => 'card', root }
    const cards = [
      { data: {}, output: 'card.svg' },
      { data: {}, output: 'nested/card.svg' }
    ]

    await generate({ ...config, cards, outputDirectory: 'old' })

    await rm(path.join(root, 'old/card.svg'))

    await mkdir(path.join(root, 'old/card.svg'))

    await rm(path.join(root, 'old/nested'), { recursive: true })

    await writeFile(path.join(root, 'old/nested'), 'a file')

    const moved = { ...config, cards, outputDirectory: 'new' }

    expect((await generate(moved)).cleaned).toEqual(['nested/card.svg'])

    expect(await readFile(path.join(root, 'old/nested'), 'utf8')).toBe('a file')

    expect((await generate(moved)).skipped).toEqual(['card.svg', 'nested/card.svg'])
  })

  test('replaces a card with a folder of the same name only after rendering', async () => {
    const root = await createRoot()
    const file = path.join(root, 'public/og/card.svg')
    const config = { clean: true, renderer: () => 'card', root }
    const cards = [
      { data: {}, output: 'card.svg/nested.svg' },
      { data: {}, output: 'other.svg' }
    ]

    await generate({ ...config, cards: [{ data: {}, output: 'card.svg' }] })

    await expect(
      generate({
        ...config,
        cards,
        renderer: () => {
          throw new Error('render failed')
        }
      })
    ).rejects.toThrow('render failed')

    expect(await readFile(file, 'utf8')).toBe('card')

    const renderer = vi.fn(() => 'card')
    const result = await generate({ ...config, cards, renderer })

    expect(renderer).toHaveBeenCalledTimes(2)

    expect(result.cleaned).toEqual(['card.svg'])

    expect([...result.generated].sort()).toEqual(['card.svg/nested.svg', 'other.svg'])

    expect(await readFile(path.join(file, 'nested.svg'), 'utf8')).toBe('card')

    expect((await generate({ ...config, cards }, { check: true })).stale).toEqual([])
  })

  test('keeps staged cards apart when a renderer reuses its buffer', async () => {
    const root = await createRoot()
    const shared = Buffer.alloc(1)
    const config = { clean: true, concurrency: 1, root }

    const renderer = (data: CardData) => {
      shared.write(data.title)

      return shared
    }

    await generate({ ...config, cards: [{ data: { title: 'O' }, output: 'card.svg' }], renderer })

    const cards = ['A', 'B'].map(title => ({ data: { title }, output: `card.svg/${title}.svg` }))

    await generate({ ...config, cards, renderer })

    for (const title of ['A', 'B']) {
      expect(await readFile(path.join(root, `public/og/card.svg/${title}.svg`), 'utf8')).toBe(title)
    }
  })

  test('reports stale outputs in check mode without writing', async () => {
    const root = await createRoot()
    const output = path.join(root, 'public/og/index.svg')

    const result = await generate(
      {
        cards: [{ data: { title: 'Missing' }, output: 'index.svg' }],
        renderer: data => `<svg>${data.title}</svg>`,
        root
      },
      { check: true }
    )

    expect(result.stale).toEqual(['index.svg'])

    await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('reserves both manifest paths before writing any outputs', async () => {
    const root = await createRoot()
    const renderer = vi.fn(() => '<svg/>')

    const config = {
      cards: [{ data: {}, output: 'card.svg' }],
      renderer,
      root,
      routeManifest: true
    }

    await writeFile(path.join(root, 'input.json'), '{}')

    await expect(
      generate({
        ...config,
        assets: [{ output: 'manifest.json', source: 'input.json' }]
      })
    ).rejects.toThrow('Duplicate OG output')

    for (const manifest of ['public/og/card.svg', 'public/og/manifest.json']) {
      await expect(generate({ ...config, cache: { manifest } })).rejects.toThrow('Duplicate OG output')
    }

    expect(renderer).not.toHaveBeenCalled()

    await expect(readFile(path.join(root, 'public/og/manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('preserves renderer file selection even when a shared source glob includes every choice', async () => {
    const root = await createRoot()
    const renderer: OgRenderer<CardData> = data => `<svg>${data.title}</svg>`
    let selected = 'example[1].txt'

    renderer.sourceFiles = () => [selected]

    const config = {
      cache: { sources: ['*.txt'] },
      cards: [{ data: { title: 'Card' }, output: 'card.svg' }],
      renderer: createEncodedRenderer(renderer),
      root
    }

    await writeFile(path.join(root, selected), 'first')

    await writeFile(path.join(root, 'other.txt'), 'second')

    await generate(config)

    expect((await generate(config, { check: true })).stale).toEqual([])

    selected = 'other.txt'

    expect((await generate(config, { check: true })).stale).toEqual(['card.svg'])
  })

  test('rejects traversal and duplicate output paths', async () => {
    const root = await createRoot()
    const renderer: OgRenderer<CardData> = data => `<svg>${data.title}</svg>`

    await expect(
      generate({
        cards: [{ data: { title: 'Escape' }, output: '../escape.svg' }],
        renderer,
        root
      })
    ).rejects.toThrow('must stay inside')

    await expect(
      generate({
        cards: [
          { data: { title: 'One' }, output: 'same.svg' },
          { data: { title: 'Two' }, output: 'same.svg' }
        ],
        renderer,
        root
      })
    ).rejects.toThrow('Duplicate OG output')
  })
})
