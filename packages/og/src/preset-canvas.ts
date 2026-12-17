import type { PresetTheme } from './preset-themes.js'
import type { PresetCopyOptions, PresetTextOptions, PresetWrapOptions } from './preset-types.js'
import type { OgFormat } from './types.js'
import { balanceMeasuredText, type LoadedFont, type PresetTextStyle, wrapMeasuredText } from './typography.js'

export const MARGIN = 72
export const CONTENT_TOP = 136

/** Keep exported coordinates short without visible rounding. */
export const round = (value: number): number => Math.round(value * 100) / 100

export const escapeXml = (value: string): string => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll('\'', '&#39;')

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
  theme: PresetTheme
}

const anchors = { center: 'middle', left: 'start', right: 'end' } as const
const alignmentOffset = { center: 0.5, left: 0, right: 1 } as const

/** Measured drawing primitives shared by built-in and project-owned layouts. */
export const createCanvas = ({ accent, code, copy: cardCopy, font, format, theme }: CanvasOptions) => {
  const styles = new Map<string, PresetTextStyle>()
  let usesCode = false

  const styleFor = (options: { code?: boolean, letterSpacing?: number, weight?: number }): PresetTextStyle => {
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

    if (format === 'svg') {
      const anchor = align === 'left' ? '' : ` text-anchor="${anchors[align]}"`
      const spacing = style.letterSpacing ? ` letter-spacing="${round(style.letterSpacing)}"` : ''
      const family = escapeXml((options.code ? code : font).family)

      return `<text x="${x}" y="${y}"${anchor} ${fill} font-family="${family}" ` +
        `font-size="${size}" font-weight="${style.weight}"${spacing}>${escapeXml(value)}</text>`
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

  const measure = (
    value: string,
    options: { code?: boolean, letterSpacing?: number, size: number, weight?: number }
  ) => (
    styleFor(options).measure(value, options.size)
  )

  const badge = (x: number, y: number, maximumWidth: number): string => {
    const style = { letterSpacing: 1.1, size: BADGE_SIZE, weight: 650 }
    const label = line(cardCopy.badge, { ...style, maximumWidth: maximumWidth - 62 })
    const width = round(measure(label, style) + 60)

    return `<rect x="${x}" y="${round(y)}" width="${width}" height="${BADGE_HEIGHT}" rx="20" fill="${escapeXml(theme.panel)}" stroke="${escapeXml(theme.foreground)}" stroke-opacity="0.16"/>` +
      `<circle cx="${x + 22}" cy="${round(y + BADGE_HEIGHT / 2)}" r="5" fill="${escapeXml(accent)}"/>` +
      text(label, { ...style, x: x + 38, y: y + 26 })
  }

  const block = (options: CanvasBlockOptions): CanvasBlock => {
    const { leading = TITLE_LEADING, tracking = TITLE_TRACKING } = options
    const { bottom, maximumDescriptionLines = 2, maximumTitleLines = 3, position = 'center', top, width, x } = options
    const available = bottom - top

    const wrapDescription = (maximumLines: number) => maximumLines < 1 ?
      [] :
      wrap(cardCopy.description ?? '', {
        balance: true,
        maximumLines,
        maximumWidth: Math.min(width, 840),
        size: DESCRIPTION_SIZE
      })

    const wrapTitle = (size: number, maximumLines: number) => wrap(cardCopy.title, {
      balance: true,
      letterSpacing: size * tracking,
      maximumLines,
      maximumWidth: width,
      size,
      weight: 750
    })

    const badgeHeight = cardCopy.badge ? BADGE_HEIGHT + 26 : 0
    let descriptionLines = wrapDescription(maximumDescriptionLines)
    let size = 0
    let titleLines: string[] = []

    const copyHeight = () => badgeHeight + titleLines.length * size * leading +
      (descriptionLines.length ? 24 + descriptionLines.length * DESCRIPTION_LEADING : 0)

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
      parts.push(badge(x, y, width))

      y += badgeHeight
    }

    for (const [index, value] of titleLines.entries()) {
      parts.push(text(value, {
        letterSpacing: size * tracking,
        size,
        weight: 750,
        x,
        y: y + size * 0.86 + index * size * leading
      }))
    }

    y += titleLines.length * size * leading + 24

    for (const [index, value] of descriptionLines.entries()) {
      parts.push(text(value, {
        color: theme.muted,
        size: DESCRIPTION_SIZE,
        x,
        y: y + 25 + index * DESCRIPTION_LEADING
      }))
    }

    return { height, svg: parts.join('') }
  }

  const copy = (options: PresetCopyOptions): string => block(options).svg

  return {
    /** Copy with its measured height, so a layout can place content right below it. */
    block,
    copy,
    /** Embed only the faces that were drawn. Call after rendering the layout. */
    css: () => `${font.css}${usesCode ? code.css : ''}`,
    line,
    measure,
    text,
    wrap
  }
}

export type PresetCanvas = ReturnType<typeof createCanvas>
