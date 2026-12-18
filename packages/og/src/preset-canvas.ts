import type { PresetTheme } from './preset-themes.js'
import type { PresetCopyOptions, PresetTextOptions, PresetWrapOptions } from './preset-types.js'
import type { OgFormat } from './types.js'
import { balanceMeasuredText, type LoadedFont, type PresetTextStyle, wrapMeasuredText } from './typography.js'

export const MARGIN = 72
export const CONTENT_TOP = 136

/** Keep exported coordinates short without visible rounding. */
export const round = (value: number): number => Math.round(value * 100) / 100

export const escapeXml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const TITLE_TRACKING = -0.022
const TITLE_LEADING = 1.08
const DESCRIPTION_SIZE = 27
const DESCRIPTION_LEADING = 39
const BADGE_HEIGHT = 40
const BADGE_SIZE = 17

export interface CanvasCopy {
  badge: string
  description: string | undefined
  title: string
}

/** Adjustments for built-in layouts with display-size titles. */
export interface CanvasBlockOptions extends PresetCopyOptions {
  leading?: number
  /** Grows the badge and description with the title on tall canvases. Defaults to 1. */
  scale?: number
  tracking?: number
}

export interface CanvasBlock {
  height: number
  svg: string
}

interface CanvasOptions {
  accent: string
  code: LoadedFont
  copy: CanvasCopy
  font: LoadedFont
  format: OgFormat
  /** Collects drawn graphemes that no font could draw. Canvases of one card share it. */
  missing: Set<string>
  theme: PresetTheme
}

/**
 * The largest candidate at which every value fits. When none does, the size at which the widest value fits,
 * down to a minimum, so long figures shrink before they lose characters.
 */
export const fitSize = (
  candidates: readonly number[],
  minimum: number,
  maximumWidth: number,
  widest: (size: number) => number
): number => {
  const fitting = candidates.find(candidate => widest(candidate) <= maximumWidth)

  if (fitting !== undefined) return fitting

  const smallest = candidates.at(-1) ?? minimum
  // Tracking scales with the size, so width grows in proportion to it.
  let size = Math.min(
    smallest,
    Math.max(minimum, Math.floor((smallest * maximumWidth) / Math.max(widest(smallest), 1)))
  )

  while (size > minimum && widest(size) > maximumWidth) size -= 1

  return size
}

const anchors = { center: 'middle', left: 'start', right: 'end' } as const
const alignmentOffset = { center: 0.5, left: 0, right: 1 } as const

/** Measured drawing primitives shared by built-in and project-owned layouts. */
export const createCanvas = ({ accent, code, copy: cardCopy, font, format, missing, theme }: CanvasOptions) => {
  const styles = new Map<string, PresetTextStyle>()
  let usesCode = false

  const styleFor = (options: { code?: boolean; letterSpacing?: number; weight?: number }): PresetTextStyle => {
    const { letterSpacing = 0, weight = 500 } = options
    const key = `${options.code ? 'code' : 'text'}:${weight}:${letterSpacing}`
    const cached = styles.get(key)

    if (cached) return cached

    const style = (options.code ? code : font).style(weight, letterSpacing)

    styles.set(key, style)

    return style
  }

  // Keep exported SVG text selectable. Rasterizers can ignore embedded CSS fonts, so give them outlines.
  const text = (value: string, options: PresetTextOptions): string => {
    if (!value) return ''

    const { align = 'left', color = theme.foreground, opacity, size } = options
    const style = styleFor(options)
    const fill = `fill="${escapeXml(color)}"${opacity === undefined ? '' : ` fill-opacity="${opacity}"`}`
    const x = round(options.x)
    const y = round(options.y)

    if (options.code) usesCode = true

    for (const grapheme of (options.code ? code : font).missingIn(value)) missing.add(grapheme)

    if (format === 'svg') {
      const anchor = align === 'left' ? '' : ` text-anchor="${anchors[align]}"`
      const spacing = style.letterSpacing ? ` letter-spacing="${round(style.letterSpacing)}"` : ''
      const family = escapeXml((options.code ? code : font).family)

      return (
        `<text x="${x}" y="${y}"${anchor} ${fill} font-family="${family}" ` +
        `font-size="${size}" font-weight="${style.weight}"${spacing}>${escapeXml(value)}</text>`
      )
    }

    const { paths, width } = style.outline(value, size)

    return `<path transform="translate(${round(x - width * alignmentOffset[align])} ${y})" ${fill} d="${paths}"/>`
  }

  const wrap = (value: string, options: PresetWrapOptions): string[] => {
    const parameters = {
      font: styleFor(options),
      fontSize: options.size,
      maximumLines: options.maximumLines ?? 1,
      maximumWidth: options.maximumWidth,
      value
    }

    if (!value.trim()) return []

    return options.balance ? balanceMeasuredText(parameters) : wrapMeasuredText(parameters)
  }

  const line = (value: string, options: PresetWrapOptions): string => wrap(value, options)[0] ?? ''

  const measure = (value: string, options: { code?: boolean; letterSpacing?: number; size: number; weight?: number }) =>
    styleFor(options).measure(value, options.size)

  const badge = (x: number, y: number, maximumWidth: number, scale: number): string => {
    const style = { letterSpacing: round(1.1 * scale), size: round(BADGE_SIZE * scale), weight: 650 }
    const height = round(BADGE_HEIGHT * scale)
    const label = line(cardCopy.badge, { ...style, maximumWidth: maximumWidth - 62 * scale })
    const width = round(measure(label, style) + 60 * scale)

    return (
      `<rect x="${x}" y="${round(y)}" width="${width}" height="${height}" rx="${round(height / 2)}" fill="${escapeXml(theme.panel)}" stroke="${escapeXml(theme.foreground)}" stroke-opacity="0.16"/>` +
      `<circle cx="${x + 22 * scale}" cy="${round(y + height / 2)}" r="${round(5 * scale)}" fill="${escapeXml(accent)}"/>` +
      text(label, { ...style, x: x + 38 * scale, y: y + 26 * scale })
    )
  }

  const block = (options: CanvasBlockOptions): CanvasBlock => {
    const { leading = TITLE_LEADING, scale = 1, tracking = TITLE_TRACKING } = options
    const { bottom, maximumDescriptionLines = 2, maximumTitleLines = 3, position = 'center', top, width, x } = options
    const available = bottom - top
    const descriptionSize = round(DESCRIPTION_SIZE * scale)
    const descriptionLeading = round(DESCRIPTION_LEADING * scale)

    const wrapDescription = (maximumLines: number) =>
      maximumLines < 1
        ? []
        : wrap(cardCopy.description ?? '', {
            balance: true,
            maximumLines,
            maximumWidth: Math.min(width, 840 * scale),
            size: descriptionSize
          })

    const wrapTitle = (titleSize: number, maximumLines: number) =>
      wrap(cardCopy.title, {
        balance: true,
        letterSpacing: titleSize * tracking,
        maximumLines,
        maximumWidth: width,
        size: titleSize,
        weight: 750
      })

    const badgeHeight = cardCopy.badge ? round(BADGE_HEIGHT * scale) + 26 * scale : 0
    let descriptionLines = wrapDescription(maximumDescriptionLines)
    let size = 0
    let titleLines: string[] = []

    const copyHeight = () =>
      badgeHeight +
      titleLines.length * size * leading +
      (descriptionLines.length ? 24 * scale + descriptionLines.length * descriptionLeading : 0)

    for (const candidate of options.sizes ?? [68, 60, 54, 48]) {
      size = candidate

      titleLines = wrapTitle(candidate, maximumTitleLines)

      if (copyHeight() <= available && !titleLines.at(-1)?.endsWith('…')) break
    }

    // Even the smallest title can be too tall. Give up supporting copy before words of the title.
    while (copyHeight() > available && descriptionLines.length > 0) {
      descriptionLines = wrapDescription(descriptionLines.length - 1)
    }

    while (copyHeight() > available && titleLines.length > 1) {
      titleLines = wrapTitle(size, titleLines.length - 1)
    }

    const height = copyHeight()
    const shift = { bottom: 1, center: 0.5, top: 0 }[position]
    let y = top + Math.max(0, available - height) * shift
    const parts: string[] = []

    if (cardCopy.badge) {
      parts.push(badge(x, y, width, scale))

      y += badgeHeight
    }

    for (const [index, value] of titleLines.entries()) {
      parts.push(
        text(value, {
          letterSpacing: size * tracking,
          size,
          weight: 750,
          x,
          y: y + size * 0.86 + index * size * leading
        })
      )
    }

    y += titleLines.length * size * leading + 24 * scale

    for (const [index, value] of descriptionLines.entries()) {
      parts.push(
        text(value, {
          color: theme.muted,
          size: descriptionSize,
          x,
          y: y + 25 * scale + index * descriptionLeading
        })
      )
    }

    return { height, svg: parts.join('') }
  }

  const copy = (options: PresetCopyOptions): string => block(options).svg

  return {
    /** Copy with its measured height, so a layout can place content right below it. */
    block,
    copy,
    /** Embed only the faces that were drawn. Call after rendering the layout. */
    css: () => `${font.css()}${usesCode ? code.css() : ''}`,
    line,
    measure,
    text,
    wrap
  }
}

export type PresetCanvas = ReturnType<typeof createCanvas>
