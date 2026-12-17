import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { generate } from '../src/generate.js'
import { createPresetRenderer, definePresetConfig } from '../src/presets.js'
import { createFontLoader } from '../src/typography.js'

const packageRequire = createRequire(import.meta.url)
const regular = packageRequire.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
const italic = packageRequire.resolve('@fontsource-variable/inter/files/inter-latin-wght-italic.woff2')

describe('preset typography', () => {
  it('draws the supplied font even when the family is uninstalled and the file changes in place', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'og-font-'))

    try {
      const file = 'brand[1].woff2'
      const target = path.join(root, file)
      const output = path.join(root, 'public/og/index.png')

      const pixels = () => sharp(output)
        .extract({ height: 100, left: 72, top: 200, width: 700 })
        .raw()
        .toBuffer()

      const config = definePresetConfig({
        cards: [{ data: { title: 'Glyphs A123' }, output: 'index.png' }],
        preset: { typography: { family: 'OG fixture font', file } },
        root
      })

      await copyFile(regular, target)

      await copyFile(italic, path.join(root, 'brand1.woff2'))

      await generate(config)

      const before = await pixels()

      await copyFile(italic, target)

      expect((await generate(config, { check: true })).stale).toEqual(['index.png'])

      await generate(config)

      expect(before.equals(await pixels())).toBe(false)

      const changed = await readFile(output)

      await generate(config, { force: true })

      expect(changed.equals(await readFile(output))).toBe(true)

      expect((await generate(config, { check: true })).stale).toEqual([])
    } finally {
      await rm(root, { force: true, recursive: true })
    }
  })

  it('shapes repeated text once and keeps results correct after the cache fills', async () => {
    const font = (await createFontLoader()('.', 'abc')).style(650)
    const first = font.outline('Repeated title', 60)

    expect(font.outline('Repeated title', 60)).toEqual(first)

    expect(font.measure('Repeated title', 30)).toBeCloseTo(first.width / 2)

    for (let index = 0; index < 1100; index += 1) font.measure(`w${index}`, 20)

    expect(font.outline('Repeated title', 60)).toEqual(first)
  })

  it('uses the same variable font weight and letter spacing for wrapping and outlines', async () => {
    const title = 'A useful preview'
    const font = await createFontLoader()('.', title)
    const body = font.style(500)
    const bold = font.style(800)
    const spaced = font.style(500, 1.5)
    const normalLine = body.outline(title, 60)
    const boldLine = bold.outline(title, 60)

    expect(normalLine.paths).not.toBe(boldLine.paths)

    expect(normalLine.width).toBe(body.measure(title, 60))

    expect(boldLine.width).toBe(bold.measure(title, 60))

    expect(boldLine.width).toBeGreaterThan(normalLine.width)

    expect(spaced.measure(title, 60)).toBeCloseTo(normalLine.width + 1.5 * (title.length - 1))
  })

  it('resolves missing glyphs from bundled subsets and keeps exported SVG text selectable', async () => {
    const title = 'Café Ω Ж'
    const renderer = createPresetRenderer()
    const font = await createFontLoader()('.', title)
    const style = font.style(800)

    expect(style.outline('Ω', 60).paths).not.toBe(style.outline('Ж', 60).paths)

    expect(style.outline('é', 60)).toEqual(style.outline('e\u0301', 60))

    const svg = await renderer({ title }, {
      format: 'svg', height: 630, outputPath: 'index.svg', root: '.', width: 1200
    })

    expect(svg).toContain(`>${title}</text>`)

    expect(svg).toContain('unicode-range:U+3a9')

    expect(svg).toContain('unicode-range:U+416')
  })
})
