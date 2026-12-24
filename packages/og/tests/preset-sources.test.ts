import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { generate } from '../src/generate.js'
import { definePresetConfig, type PresetCardData, type PresetConfig, type PresetLayoutContext } from '../src/presets.js'
import type { OgCard } from '../src/types.js'

let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'santi-og-preset-sources-'))
})

afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})

const writeImage = async (file: string, background: string): Promise<void> => {
  await sharp({ create: { background, channels: 3, height: 16, width: 16 } })
    .png()
    .toFile(path.resolve(root, file))
}

const manifest = path.join('public', 'og', 'manifest.json')

const cardUrls = async (): Promise<string[]> => {
  const contents = await readFile(path.join(root, manifest), 'utf8')

  return contents.match(/\/og\/\w+\.png\?v=[\da-f]{12}/gu) ?? []
}

describe('preset source fingerprints', () => {
  test('only regenerates and versions cards that use the changed logo or cover', async () => {
    const cover = path.join(root, 'cover.png')

    await writeImage('logo.png', 'red')

    await writeImage('override.png', 'blue')

    await writeImage(cover, 'green')

    await writeFile(path.join(root, 'extra.txt'), 'first')

    const config = definePresetConfig({
      cards: [
        { data: { image: cover, title: 'Home' }, output: 'home.png', route: { pathname: '/' } },
        { data: { brand: { name: 'Docs' }, title: 'Docs' }, output: 'docs.png', route: { pathname: '/docs/' } },
        {
          data: { brand: { logo: 'override.png' }, title: 'Article' },
          output: 'article.png',
          route: { pathname: '/article/' },
          sources: ['extra.txt']
        }
      ],
      preset: { brand: { logo: 'logo.png', name: 'Example' } },
      root,
      routeManifest: { cacheBust: true }
    })

    const check = async () => (await generate(config, { check: true })).stale

    await generate(config)

    const before = await cardUrls()

    expect(before).toHaveLength(3)

    expect(await check()).toEqual([])

    await writeImage('logo.png', 'orange')

    expect(await check()).toEqual(['home.png', 'docs.png', manifest])

    expect((await generate(config)).generated).toEqual(['home.png', 'docs.png'])

    const afterLogo = await cardUrls()

    expect(afterLogo[0]).not.toBe(before[0])

    expect(afterLogo[1]).not.toBe(before[1])

    expect(afterLogo[2]).toBe(before[2])

    await writeImage(cover, 'purple')

    expect(await check()).toEqual(['home.png', manifest])

    expect((await generate(config)).generated).toEqual(['home.png'])

    const afterCover = await cardUrls()

    expect(afterCover[0]).not.toBe(afterLogo[0])

    expect(afterCover.slice(1)).toEqual(afterLogo.slice(1))

    await writeImage('override.png', 'pink')

    expect(await check()).toEqual(['article.png', manifest])

    await generate(config)

    expect(await check()).toEqual([])

    await writeFile(path.join(root, 'extra.txt'), 'second')

    expect(await check()).toEqual(['article.png', manifest])
  })

  test('treats renderer files literally while explicit sources still expand globs', async () => {
    const config = definePresetConfig({
      cards: [{ data: { image: 'cover[1].png', title: 'Guide' }, output: 'guide.svg', sources: ['*.txt'] }],
      root
    })

    await writeImage('cover[1].png', 'blue')

    await writeImage('cover1.png', 'green')

    await writeFile(path.join(root, 'source.txt'), 'first')

    await generate(config)

    await writeImage('cover1.png', 'red')

    expect((await generate(config, { check: true })).stale).toEqual([])

    await writeImage('cover[1].png', 'green')

    expect((await generate(config)).generated).toEqual(['guide.svg'])

    await writeFile(path.join(root, 'source.txt'), 'second')

    expect((await generate(config, { check: true })).stale).toEqual(['guide.svg'])
  })

  test('collects fresh cards and keeps asynchronous per-card and shared sources', async () => {
    const sources = vi.fn(() => Promise.resolve(['text.txt']))
    let image = 'first.png'
    const cards = vi.fn(() => Promise.resolve([{ data: { image, title: 'Hello' }, output: 'index.svg', sources }]))
    const config = definePresetConfig({ cache: { sources: ['common.txt'] }, cards, root })

    expect(cards).not.toHaveBeenCalled()

    await writeImage(image, 'green')

    await writeFile(path.join(root, 'text.txt'), 'first')

    await writeFile(path.join(root, 'common.txt'), 'first')

    await generate(config)

    expect(sources).toHaveBeenCalledOnce()

    image = 'second.png'

    await writeImage(image, 'blue')

    await generate(config)

    await writeImage(image, 'red')

    expect((await generate(config)).generated).toEqual(['index.svg'])

    for (const source of ['text.txt', 'common.txt']) {
      await writeFile(path.join(root, source), 'second')

      expect((await generate(config)).generated).toEqual(['index.svg'])
    }

    expect((await generate(config, { check: true })).stale).toEqual([])
  })

  test('preserves pinned and inline sources without fetching during checks', async () => {
    const pinned = { sha256: 'a'.repeat(64), type: 'image/png' as const, url: 'https://example.com/logo.png' }
    const inline = 'data:image/svg+xml;base64,PHN2Zy8+'

    const config = definePresetConfig({
      cards: (): OgCard<PresetCardData>[] => [
        { data: { image: inline, title: 'One' }, output: 'one.svg' },
        { data: { brand: { logo: inline }, image: pinned, title: 'Two' }, output: 'two.svg' }
      ],
      preset: { brand: { logo: pinned, name: 'Example' }, remoteImages: {} },
      root
    })

    const result = await generate(config, { check: true })

    expect(result.cacheKey).toContain(`remote-logo-${pinned.sha256}`)

    expect(result.stale).toEqual(['one.svg', 'two.svg'])
  })

  test('keeps the pinned URL diagnostic and reports missing files with the affected output', async () => {
    const config = (image: string) =>
      definePresetConfig({
        cards: [{ data: { image, title: 'Card' }, output: 'index.svg' }],
        root
      })

    await expect(generate(config('https://example.com/cover.png'))).rejects.toThrow('must use a pinned')

    await expect(generate(config('missing.png'))).rejects.toThrow(/index\.svg.*missing\.png/u)
  })

  test('regenerates cards when preset options change without a config file', async () => {
    const stale = async (options: PresetConfig['preset']) =>
      (await generate(definePresetConfig({ ...shared, ...(options ? { preset: options } : {}) }), { check: true }))
        .stale

    const shared = { cards: [{ data: { layout: 'plain', title: 'Home' }, output: 'home.svg' }], root }
    const layout = ({ text }: PresetLayoutContext) => text('One', { size: 40, x: 72, y: 300 })
    const preset = { brand: { logo: 'logo.png', name: 'Example' }, layouts: { plain: layout }, theme: 'ocean' } as const

    await writeImage('logo.png', 'red')

    await generate(definePresetConfig({ ...shared, preset }))

    expect(await stale(preset)).toEqual([])

    // The same file under another spelling, as in a checkout elsewhere.
    expect(await stale({ ...preset, brand: { ...preset.brand, logo: path.join(root, 'logo.png') } })).toEqual([])

    expect(await stale({ ...preset, theme: 'paper' })).toEqual(['home.svg'])

    expect(await stale({ ...preset, brand: { ...preset.brand, name: 'Renamed' } })).toEqual(['home.svg'])

    expect(
      await stale({
        ...preset,
        layouts: { plain: ({ text }) => text('Two', { size: 40, x: 72, y: 300 }) }
      })
    ).toEqual(['home.svg'])
  })
})
