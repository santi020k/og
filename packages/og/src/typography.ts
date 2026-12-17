import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

import { create, type Font, type GlyphRun } from 'fontkit'

const packageRequire = createRequire(import.meta.url)
const bundledFonts = new Map<string, Promise<FontFile>>()
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
// Wrapping measures the same words and lines many times, and cards often share copy.
const MAXIMUM_CACHED_RUNS = 1000
const shapedRuns = new WeakMap<Font, Map<string, GlyphRun>>()

const shapeText = (font: Font, text: string): GlyphRun => {
  let runs = shapedRuns.get(font)

  if (!runs) {
    runs = new Map()

    shapedRuns.set(font, runs)
  }

  const cached = runs.get(text)

  if (cached) return cached

  const run = font.layout(text)

  // A server can keep one font for its whole lifetime.
  if (runs.size >= MAXIMUM_CACHED_RUNS) runs.clear()

  runs.set(text, run)

  return run
}

const graphemes = (value: string): string[] => Array.from(
  graphemeSegmenter.segment(value),
  segment => segment.segment
)

export interface PresetFontOptions {
  family?: string
  file?: string
}

export interface PresetTypographyOptions extends PresetFontOptions {
  /** Monospaced typeface used by code windows. Defaults to the bundled JetBrains Mono. */
  code?: PresetFontOptions
}

interface BundledFamily {
  directory: string
  family: string
  subsets: readonly string[]
}

const BUNDLED_FAMILIES = {
  code: {
    directory: 'jetbrains-mono',
    family: 'JetBrains Mono Variable',
    subsets: ['latin', 'latin-ext', 'greek', 'cyrillic', 'cyrillic-ext', 'vietnamese']
  },
  text: {
    directory: 'inter',
    family: 'Inter Variable',
    subsets: ['latin', 'latin-ext', 'greek', 'greek-ext', 'cyrillic', 'cyrillic-ext', 'vietnamese']
  }
} as const satisfies Record<string, BundledFamily>

interface FontMetrics {
  measure: (value: string, fontSize: number) => number
}

export interface PresetTextStyle extends FontMetrics {
  letterSpacing: number
  outline: (value: string, fontSize: number) => { paths: string, width: number }
  weight: number
}

interface FontFile {
  dataUrl: string
  font: Font
  weighted: (weight: number) => Font
}

const fontMime = (filePath: string): string => {
  const extension = path.extname(filePath).toLowerCase()

  if (extension === '.woff2') return 'font/woff2'

  if (extension === '.woff') return 'font/woff'

  if (extension === '.otf') return 'font/otf'

  return 'font/ttf'
}

const parseFont = (filePath: string, bytes: Buffer): FontFile => {
  const font = create(bytes)

  if (!('layout' in font)) throw new Error(`Preset font collections are not supported: ${filePath}`)

  const weights = new Map<number, Font>()
  const axis = font.variationAxes.wght

  return {
    dataUrl: `data:${fontMime(filePath)};base64,${bytes.toString('base64')}`,
    font,
    weighted: weight => {
      if (!axis) return font

      const wght = Math.min(axis.max, Math.max(axis.min, weight))
      const cached = weights.get(wght)

      if (cached) return cached

      const variation = font.getVariation({ wght })

      weights.set(wght, variation)

      return variation
    }
  }
}

const bundledFont = ({ directory }: BundledFamily, subset: string): Promise<FontFile> => {
  const name = `${directory}-${subset}`
  const cached = bundledFonts.get(name)

  if (cached) return cached

  const file = packageRequire.resolve(`@fontsource-variable/${directory}/files/${name}-wght-normal.woff2`)
  const loaded = readFile(file).then(bytes => parseFont(file, bytes))

  bundledFonts.set(name, loaded)

  return loaded
}

const textStyle = (
  primary: FontFile,
  fallback: ReadonlyMap<string, FontFile>,
  weight: number,
  letterSpacing: number
): PresetTextStyle => {
  const layout = (value: string, size: number, draw: boolean) => {
    const runs: { file: FontFile, text: string }[] = []
    const normalized = value.normalize('NFC')

    if (!fallback.size) runs.push({ file: primary, text: normalized })
    else {
      for (const character of normalized) {
        const file = fallback.get(character) ?? primary
        const previous = runs.at(-1)

        if (previous?.file === file) previous.text += character
        else runs.push({ file, text: character })
      }
    }

    let x = 0
    let y = 0
    let paths = ''

    for (const { file, text } of runs) {
      const font = file.weighted(weight)
      const scale = size / font.unitsPerEm
      const run = shapeText(font, text)

      // Font coordinates point up. Use the shaped offsets and advances for both paths and wrapping.
      for (const [index, position] of run.positions.entries()) {
        const glyph = run.glyphs[index]

        if (draw && glyph) {
          const left = x + position.xOffset * scale
          const top = y - position.yOffset * scale

          paths += glyph.path.transform(scale, 0, 0, -scale, left, top).toSVG()
        }

        x += position.xAdvance * scale + letterSpacing

        y -= position.yAdvance * scale
      }
    }

    return { paths, width: Math.max(0, x - letterSpacing) }
  }

  return {
    letterSpacing,
    measure: (value, size) => layout(value, size, false).width,
    outline: (value, size) => layout(value, size, true),
    weight
  }
}

const resolveFont = async (primary: FontFile, family: string, copy: string, bundled: BundledFamily) => {
  const escapedFamily = family.replaceAll(/[\\"&<>\r\n]/gu, char => `\\${char.charCodeAt(0).toString(16)} `)

  const face = (file: FontFile, range = '') => (
    `@font-face{font-family:"${escapedFamily}";src:url(${file.dataUrl});font-style:normal;font-weight:100 900${range}}`
  )

  let css = face(primary)
  const fallback = new Map<string, FontFile>()

  const missing = new Set(Array.from(`${copy}…`.normalize('NFC')).filter(character => (
    !primary.font.hasGlyphForCodePoint(character.codePointAt(0) ?? 0)
  )))

  // Embed only the additional bundled subsets actually needed by this card.
  for (const subset of bundled.subsets) {
    if (!missing.size) break

    const file = await bundledFont(bundled, subset)
    const range: string[] = []

    for (const character of missing) {
      const point = character.codePointAt(0)

      if (point === undefined || !file.font.hasGlyphForCodePoint(point)) continue

      fallback.set(character, file)

      missing.delete(character)

      range.push(`U+${point.toString(16)}`)
    }

    if (range.length) css += face(file, `;unicode-range:${range.join(',')}`)
  }

  return {
    css,
    family,
    style: (weight: number, letterSpacing = 0) => textStyle(primary, fallback, weight, letterSpacing)
  }
}

// The renderer can outlive a generation. Compare the bytes before reusing a custom typeface.
export const createFontLoader = (
  options?: PresetFontOptions,
  kind: keyof typeof BUNDLED_FAMILIES = 'text'
) => {
  const bundled = BUNDLED_FAMILIES[kind]
  let cached: { bytes: Buffer, file: string, parsed: FontFile } | undefined

  return async (root: string, copy: string) => {
    let primary: FontFile

    if (options?.file) {
      const file = path.resolve(root, options.file)
      const bytes = await readFile(file)

      if (file !== cached?.file || !cached.bytes.equals(bytes)) cached = { bytes, file, parsed: parseFont(file, bytes) }

      primary = cached.parsed
    } else {
      primary = await bundledFont(bundled, 'latin')
    }

    return resolveFont(primary, options?.family ?? bundled.family, copy, bundled)
  }
}

export type LoadedFont = Awaited<ReturnType<ReturnType<typeof createFontLoader>>>

const truncateToWidth = (
  value: string,
  maximumWidth: number,
  fontSize: number,
  font: FontMetrics
): string => {
  const ellipsis = '…'
  let output = value.replace(/[,.!?;:]?$/u, '')

  while (output && font.measure(`${output}${ellipsis}`, fontSize) > maximumWidth) {
    output = graphemes(output).slice(0, -1).join('')
  }

  return `${output}${ellipsis}`
}

const splitToken = (
  token: string,
  maximumWidth: number,
  fontSize: number,
  font: FontMetrics
): string[] => {
  const pieces: string[] = []
  let current = ''

  for (const character of graphemes(token)) {
    if (current && font.measure(`${current}${character}`, fontSize) > maximumWidth) {
      pieces.push(current)

      current = character
    } else {
      current += character
    }
  }

  if (current) pieces.push(current)

  return pieces
}

export const wrapMeasuredText = (parameters: {
  font: FontMetrics
  fontSize: number
  maximumLines: number
  maximumWidth: number
  value: string
}): string[] => {
  const words = parameters.value.trim().split(/\s+/u).flatMap(word => (
    parameters.font.measure(word, parameters.fontSize) > parameters.maximumWidth ?
      splitToken(word, parameters.maximumWidth, parameters.fontSize, parameters.font) :
      [word]
  ))

  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const next = current ? `${current} ${word}` : word

    if (current && parameters.font.measure(next, parameters.fontSize) > parameters.maximumWidth) {
      lines.push(current)

      current = word
    } else {
      current = next
    }

    if (lines.length === parameters.maximumLines) break
  }

  // The loop stops with a word still waiting once every line is full.
  const truncated = lines.length === parameters.maximumLines

  if (current && !truncated) lines.push(current)

  if (truncated && lines.length > 0) {
    const last = lines.length - 1

    lines[last] = truncateToWidth(
      lines[last] ?? '',
      parameters.maximumWidth,
      parameters.fontSize,
      parameters.font
    )
  }

  return lines
}

/** Reuse the line count of a greedy wrap while evening out the lines, so titles avoid lone last words. */
export const balanceMeasuredText = (parameters: Parameters<typeof wrapMeasuredText>[0]): string[] => {
  const greedy = wrapMeasuredText(parameters)

  if (greedy.length < 2 || greedy.at(-1)?.endsWith('…')) return greedy

  let balanced = greedy
  let low = parameters.maximumWidth / 2
  let high = parameters.maximumWidth

  for (let step = 0; step < 7; step += 1) {
    const maximumWidth = (low + high) / 2
    const candidate = wrapMeasuredText({ ...parameters, maximumWidth })

    // A narrower column can split long words or truncate. Keep only layouts with the same words.
    if (candidate.length === greedy.length && candidate.join(' ') === greedy.join(' ')) {
      balanced = candidate

      high = maximumWidth
    } else {
      low = maximumWidth
    }
  }

  return balanced
}
