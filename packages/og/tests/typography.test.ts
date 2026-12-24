import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it as test } from 'vitest'

import { generate } from '../src/generate.js'
import { getPresetSettings } from '../src/preset-marker.js'
import {
  createPresetRenderer,
  definePresetConfig,
  type PresetCardData,
  type PresetRendererOptions,
  type PresetWarning
} from '../src/presets.js'
import type { OgFormat } from '../src/types.js'
import { createFontLoader, wrapMeasuredText } from '../src/typography.js'

const packageRequire = createRequire(import.meta.url)
const regular = packageRequire.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
const italic = packageRequire.resolve('@fontsource-variable/inter/files/inter-latin-wght-italic.woff2')
// Inter has no division slash (U+2215) or turned comma (U+02BB). These subsets of the other bundled family do.
const monoLatin = packageRequire.resolve(
  '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2'
)
const monoItalic = packageRequire.resolve(
  '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-italic.woff2'
)
const monoLatinExt = packageRequire.resolve(
  '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2'
)

const render = async (
  data: PresetCardData,
  options: PresetRendererOptions = {},
  format: OgFormat = 'svg'
): Promise<{ output: Buffer | string; warnings: PresetWarning[] }> => {
  const warnings: PresetWarning[] = []

  const output = await createPresetRenderer({ ...options, onWarning: warning => warnings.push(warning) })(data, {
    format,
    height: 630,
    outputPath: path.resolve('public/og/card.png'),
    root: path.resolve('.'),
    width: 1200
  })

  if (typeof output !== 'string' && !Buffer.isBuffer(output)) throw new Error('Expected SVG or a buffer.')

  return { output, warnings }
}

describe('preset typography', () => {
  test('draws the supplied font even when the family is uninstalled and the file changes in place', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'og-font-'))

    try {
      const file = 'brand[1].woff2'
      const target = path.join(root, file)
      const output = path.join(root, 'public/og/index.png')

      const pixels = () => sharp(output).extract({ height: 100, left: 72, top: 200, width: 700 }).raw().toBuffer()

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

  test('shapes repeated text once and keeps results correct after the cache fills', async () => {
    const font = (await createFontLoader()('.', 'abc')).style(650)
    const first = font.outline('Repeated title', 60)

    expect(font.outline('Repeated title', 60)).toEqual(first)

    expect(font.measure('Repeated title', 30)).toBeCloseTo(first.width / 2)

    for (let index = 0; index < 1100; index += 1) font.measure(`w${index}`, 20)

    expect(font.outline('Repeated title', 60)).toEqual(first)
  })

  test('uses the same variable font weight and letter spacing for wrapping and outlines', async () => {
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

  test('resolves missing glyphs from bundled subsets and keeps exported SVG text selectable', async () => {
    const title = 'Café Ω Ж'
    const renderer = createPresetRenderer()
    const font = await createFontLoader()('.', title)
    const style = font.style(800)

    expect(style.outline('Ω', 60).paths).not.toBe(style.outline('Ж', 60).paths)

    expect(style.outline('é', 60)).toEqual(style.outline('e\u0301', 60))

    const svg = await renderer(
      { title },
      {
        format: 'svg',
        height: 630,
        outputPath: 'index.svg',
        root: '.',
        width: 1200
      }
    )

    expect(svg).toContain(`>${title}</text>`)

    expect(svg).toContain('unicode-range:U+3a9')

    expect(svg).toContain('unicode-range:U+416')
  })
})

describe('fallback fonts', () => {
  test('draws characters the typeface lacks from the first fallback that has them', async () => {
    const title = 'Ratio 1∕2'
    const tofu = await createFontLoader()('.', title)
    const covered = await createFontLoader({ fallbacks: [{ file: monoLatin }] })('.', title)

    expect(covered.style(700).outline('∕', 60).paths).not.toBe(tofu.style(700).outline('∕', 60).paths)

    expect(covered.style(700).outline('Ratio', 60)).toEqual(tofu.style(700).outline('Ratio', 60))

    const { output, warnings } = await render({ title }, { typography: { fallbacks: [{ file: monoLatin }] } })

    expect(warnings).toEqual([])

    expect(output).toContain(`>${title}</text>`)

    expect(output).toContain('unicode-range:U+2215}')
  })

  test('tries fallbacks in order for each character', async () => {
    const draw = async (fallbacks: readonly string[]) => {
      const { output } = await render(
        { title: '∕ ŉ' },
        { typography: { fallbacks: fallbacks.map(file => ({ file })) } },
        'png'
      )

      if (!Buffer.isBuffer(output)) throw new Error('Expected PNG output.')

      return output
    }

    const upright = await draw([monoLatin, monoItalic])

    expect(upright.equals(await draw([monoLatin]))).toBe(true)

    expect(upright.equals(await draw([monoItalic, monoLatin]))).toBe(false)

    // Each character keeps looking past fallbacks that lack it.
    const { output, warnings } = await render(
      { title: '∕ ŉ' },
      {
        typography: { fallbacks: [{ file: monoLatinExt }, { file: monoLatin }] }
      }
    )

    expect(warnings).toEqual([])

    expect(output).toContain('unicode-range:U+149}')

    expect(output).toContain('unicode-range:U+2215}')
  })

  test('warns once per card with the characters no font can draw', async () => {
    const { warnings } = await render(
      { description: '世界 ∕', title: 'Hello 世界 🚀' },
      {
        typography: { fallbacks: [{ file: monoLatin }] }
      }
    )

    expect(warnings).toEqual([
      {
        characters: ['世', '界', '🚀'],
        message:
          'public/og/card.png: no preset font has a glyph for 世 (U+4E16), 界 (U+754C), 🚀 (U+1F680), ' +
          'so they render as empty boxes. Add a font that covers them to preset.typography.fallbacks.',
        outputPath: path.resolve('public/og/card.png'),
        type: 'missing-glyphs'
      }
    ])

    expect((await render({ title: '∕' })).warnings.map(warning => warning.message)).toEqual([
      'public/og/card.png: no preset font has a glyph for ∕ (U+2215), so it renders as an empty box. ' +
        'Add a font that covers it to preset.typography.fallbacks.'
    ])
  })

  test('keeps a joined emoji in one font and names all of its code points', async () => {
    const { warnings } = await render({ title: 'Team 👩‍💻' })

    expect(warnings[0]).toMatchObject({ characters: ['👩‍💻'] })

    expect(warnings[0]?.message).toContain('👩‍💻 (U+1F469 U+200D U+1F4BB)')
  })

  test('reports only drawn copy, not file paths or other data', async () => {
    const { warnings } = await render({ image: 'images/世界.png', title: 'Hello' })

    expect(warnings).toEqual([])
  })

  test('shares text fallbacks with code unless code sets its own', async () => {
    const card = { code: 'const mark = "ʻ"', title: 'Code', variant: 'code' } as const
    const fallbacks = [{ file: regular }]

    expect((await render(card)).warnings.map(warning => warning.type)).toEqual(['missing-glyphs'])

    expect((await render(card, { typography: { fallbacks } })).warnings).toEqual([])

    expect((await render(card, { typography: { code: { fallbacks: [] }, fallbacks } })).warnings).toMatchObject([
      { characters: ['ʻ'] }
    ])
  })

  test('tracks fallback files by content and ignores the warning handler in the cache key', () => {
    const typography = { code: { fallbacks: [{ file: 'fonts/code-cjk.otf' }] }, fallbacks: [{ file: 'fonts/cjk.otf' }] }
    const renderer = createPresetRenderer({ typography })

    expect(renderer.sourceFiles?.({ title: 'Hello' })).toEqual(['fonts/cjk.otf', 'fonts/code-cjk.otf'])

    expect(getPresetSettings(createPresetRenderer({ onWarning: () => undefined }))).toBe(
      getPresetSettings(createPresetRenderer())
    )

    expect(getPresetSettings(createPresetRenderer({ typography: { fallbacks: [{ file: 'a.otf' }] } }))).toBe(
      getPresetSettings(createPresetRenderer({ typography: { fallbacks: [{ file: 'b.otf' }] } }))
    )

    expect(getPresetSettings(renderer)).not.toBe(getPresetSettings(createPresetRenderer()))
  })
})

describe('shortened copy', () => {
  const font = { measure: (value: string) => value.length }

  test('puts the ellipsis against the last kept word', () => {
    expect(wrapMeasuredText({ font, fontSize: 1, maximumLines: 1, maximumWidth: 4, value: 'ab c dd' })).toEqual(['ab…'])

    expect(wrapMeasuredText({ font, fontSize: 1, maximumLines: 1, maximumWidth: 5, value: 'ab, c dd' })).toEqual([
      'ab…'
    ])
  })
})
