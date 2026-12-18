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
    runs = new Map<string, GlyphRun>()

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

const graphemes = (value: string): string[] => Array.from(graphemeSegmenter.segment(value), segment => segment.segment)

export interface PresetFallbackFont {
  /** Font file, absolute or relative to the project root. Collections such as .ttc files are not supported. */
  file: string
}

export interface PresetFontOptions {
  /**
   * Fonts for characters the typeface cannot draw, such as CJK, Arabic, Hebrew or symbols. Each character uses
   * the first fallback that has an outline for it. The code typeface uses the text fallbacks unless it sets its own.
   */
  fallbacks?: readonly PresetFallbackFont[]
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
  outline: (value: string, fontSize: number) => { paths: string; width: number }
  weight: number
}

interface FontFile {
  /** Computed on first use, because only SVG output embeds faces and fallback files can be large. */
  dataUrl: () => string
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
  let dataUrl: string | undefined

  return {
    dataUrl: () => {
      dataUrl ??= `data:${fontMime(filePath)};base64,${bytes.toString('base64')}`

      return dataUrl
    },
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

// Shaping hides these, so no font needs a glyph for them.
const INVISIBLE = /^[\p{Cc}\p{Default_Ignorable_Code_Point}]$/u
const BLANK = /^\p{White_Space}$/u

/** A font draws a grapheme when it has an outline for every visible code point, so clusters stay in one font. */
const draws = (file: FontFile, grapheme: string): boolean => {
  for (const character of grapheme) {
    if (INVISIBLE.test(character)) continue

    const point = character.codePointAt(0) ?? 0

    if (!file.font.hasGlyphForCodePoint(point)) return false

    // Color bitmap fonts map emoji to glyphs without outlines, which would draw nothing.
    if (!BLANK.test(character) && !file.font.glyphForCodePoint(point).path.commands.length) return false
  }

  return true
}

const textStyle = (
  primary: FontFile,
  fallback: ReadonlyMap<string, FontFile>,
  weight: number,
  letterSpacing: number
): PresetTextStyle => {
  const layout = (value: string, size: number, draw: boolean) => {
    const runs: { file: FontFile; text: string }[] = []
    const normalized = value.normalize('NFC')

    if (fallback.size) {
      for (const grapheme of graphemes(normalized)) {
        const file = fallback.get(grapheme) ?? primary
        const previous = runs.at(-1)

        if (previous?.file === file) previous.text += grapheme
        else runs.push({ file, text: grapheme })
      }
    } else runs.push({ file: primary, text: normalized })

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

const resolveFont = async (
  primary: FontFile,
  family: string,
  copy: string,
  candidates: readonly (() => Promise<FontFile>)[]
) => {
  const escapedFamily = family.replaceAll(/[\\"&<>\r\n]/gu, char => `\\${char.charCodeAt(0).toString(16)} `)

  const face = (file: FontFile, range = '') =>
    `@font-face{font-family:"${escapedFamily}";src:url(${file.dataUrl()});font-style:normal;font-weight:100 900${range}}`

  const fallback = new Map<string, FontFile>()
  const faces: { file: FontFile; points: Set<number> }[] = []
  const missing = new Set(graphemes(`${copy}…`.normalize('NFC')).filter(grapheme => !draws(primary, grapheme)))

  // Load and embed only the fonts this card needs, in order of preference.
  for (const load of candidates) {
    if (!missing.size) break

    const file = await load()
    const points = new Set<number>()

    for (const grapheme of missing) {
      if (!draws(file, grapheme)) continue

      fallback.set(grapheme, file)

      missing.delete(grapheme)

      for (const character of grapheme) points.add(character.codePointAt(0) ?? 0)
    }

    if (points.size) faces.push({ file, points })
  }

  return {
    /** Faces for exported SVG text. Each fallback covers only the code points it draws for this card. */
    css: () =>
      face(primary) +
      faces
        .map(({ file, points }) =>
          face(file, `;unicode-range:${Array.from(points, point => `U+${point.toString(16)}`).join(',')}`)
        )
        .join(''),
    family,
    /** Graphemes of a string that no configured font can draw, in order. */
    missingIn: (value: string): string[] =>
      missing.size ? graphemes(value.normalize('NFC')).filter(grapheme => missing.has(grapheme)) : [],
    style: (weight: number, letterSpacing = 0) => textStyle(primary, fallback, weight, letterSpacing)
  }
}

/** Parsed font files by path. Loaders of one renderer share it, so a large fallback is parsed once. */
export type FontFileCache = Map<string, { bytes: Buffer; parsed: FontFile }>

export const createFontLoader = (
  options?: PresetFontOptions,
  kind: keyof typeof BUNDLED_FAMILIES = 'text',
  /** Fallbacks to use when the options set none, so code can share the text fallbacks. */
  inheritedFallbacks: readonly PresetFallbackFont[] = [],
  files: FontFileCache = new Map()
) => {
  const bundled = BUNDLED_FAMILIES[kind]
  const fallbacks = options?.fallbacks ?? inheritedFallbacks

  // The renderer can outlive a generation. Compare the bytes before reusing a custom typeface.
  const load = async (file: string): Promise<FontFile> => {
    const bytes = await readFile(file)
    const cached = files.get(file)

    if (cached?.bytes.equals(bytes)) return cached.parsed

    const parsed = parseFont(file, bytes)

    files.set(file, { bytes, parsed })

    return parsed
  }

  return async (root: string, copy: string) => {
    const primary = options?.file ? await load(path.resolve(root, options.file)) : await bundledFont(bundled, 'latin')

    // Bundled subsets complete the bundled typeface first, so adding a fallback never changes covered text.
    return resolveFont(primary, options?.family ?? bundled.family, copy, [
      ...bundled.subsets.map(subset => () => bundledFont(bundled, subset)),
      ...fallbacks.map(
        ({ file }) =>
          () =>
            load(path.resolve(root, file))
      )
    ])
  }
}

export type LoadedFont = Awaited<ReturnType<ReturnType<typeof createFontLoader>>>

const truncateToWidth = (value: string, maximumWidth: number, fontSize: number, font: FontMetrics): string => {
  const ellipsis = '…'
  // The ellipsis belongs against the last kept word, never after a space or a comma.
  const settle = (text: string) => text.replace(/[\s,.!?;:]+$/u, '')
  let output = settle(value)

  while (output && font.measure(`${output}${ellipsis}`, fontSize) > maximumWidth) {
    output = settle(graphemes(output).slice(0, -1).join(''))
  }

  return `${output}${ellipsis}`
}

const splitToken = (token: string, maximumWidth: number, fontSize: number, font: FontMetrics): string[] => {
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
  const words = parameters.value
    .trim()
    .split(/\s+/u)
    .flatMap(word =>
      parameters.font.measure(word, parameters.fontSize) > parameters.maximumWidth
        ? splitToken(word, parameters.maximumWidth, parameters.fontSize, parameters.font)
        : [word]
    )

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

    lines[last] = truncateToWidth(lines[last] ?? '', parameters.maximumWidth, parameters.fontSize, parameters.font)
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
