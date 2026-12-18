import { escapeXml, type PresetCanvas, round } from './preset-canvas.js'
import { codeLines, tokenizeLine } from './preset-code.js'
import { type PresetTheme, readableOn } from './preset-themes.js'
import type { PresetCardData } from './preset-types.js'

export interface PresetArt {
  /** How far the drawing reaches past its box on every side, such as an outer ring. */
  bleed?: number
  height: number
  /** SVG fragment with its origin at the artwork's top-left corner. */
  svg: string
  width: number
}

interface ArtContext {
  accent: string
  canvas: PresetCanvas
  theme: PresetTheme
}

const bar = (x: number, y: number, width: number, height: number, fill: string, opacity: number): string =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" fill="${fill}" opacity="${opacity}"/>`

const colors = ({ accent, theme }: ArtContext) => ({
  background: escapeXml(theme.background),
  color: escapeXml(accent),
  foreground: escapeXml(theme.foreground),
  panel: escapeXml(theme.panel)
})

const shadow = (x: number, y: number, width: number, height: number, radius: number): string =>
  `<rect x="${x}" y="${y + 18}" width="${width}" height="${height}" rx="${radius}" fill="#000000" opacity="0.3" filter="url(#soft)"/>`

/** A layered page with a landscape lead image. */
export const articleArt = (context: ArtContext): PresetArt => {
  const { background, color, foreground, panel } = colors(context)

  return {
    height: 500,
    svg: `
      <g transform="rotate(5 170 250)">
        <rect x="46" y="14" width="330" height="452" rx="22" fill="${color}" opacity="0.2"/>
      </g>
      <g transform="rotate(-4 170 250)">
        ${shadow(16, 8, 330, 452, 22)}
        <rect x="16" y="8" width="330" height="452" rx="22" fill="${panel}" stroke="${foreground}" stroke-opacity="0.2"/>
        <clipPath id="lead"><rect x="38" y="30" width="286" height="168" rx="12"/></clipPath>
        <g clip-path="url(#lead)">
          <rect x="38" y="30" width="286" height="168" fill="${color}"/>
          <circle cx="256" cy="82" r="24" fill="${background}" opacity="0.85"/>
          <path d="M38 168l76-74 60 56 34-30 116 92H38z" fill="${background}" opacity="0.38"/>
          <path d="M38 198v-18l92-46 70 40 48-22 76 46z" fill="${background}" opacity="0.62"/>
        </g>
        ${bar(38, 226, 262, 18, foreground, 0.92)}
        ${bar(38, 254, 188, 18, foreground, 0.92)}
        <circle cx="50" cy="302" r="12" fill="${color}"/>
        ${bar(72, 297, 92, 10, foreground, 0.4)}
        ${bar(38, 338, 286, 9, foreground, 0.22)}
        ${bar(38, 360, 272, 9, foreground, 0.22)}
        ${bar(38, 382, 284, 9, foreground, 0.22)}
        ${bar(38, 404, 170, 9, foreground, 0.22)}
      </g>`,
    width: 392
  }
}

/** A documentation window with navigation, prose, and a code sample. */
export const docsArt = (context: ArtContext): PresetArt => {
  const { background, color, foreground, panel } = colors(context)

  const navigation = [70, 92, 58, 84, 66, 78, 50]
    .map((width, index) => {
      const y = 84 + index * 34

      return index === 1
        ? `<rect x="16" y="${y - 12}" width="126" height="30" rx="8" fill="${color}" opacity="0.2"/>${bar(28, y - 2, width, 10, color, 1)}`
        : bar(28, y - 2, width, 10, foreground, 0.26)
    })
    .join('')

  return {
    height: 400,
    svg: `
      ${shadow(0, 0, 500, 400, 20)}
      <rect width="500" height="400" rx="20" fill="${panel}" stroke="${foreground}" stroke-opacity="0.2"/>
      <path d="M0 46h500M158 46v354" stroke="${foreground}" stroke-opacity="0.13"/>
      <circle cx="26" cy="23" r="6" fill="${color}"/>
      <circle cx="46" cy="23" r="6" fill="${foreground}" opacity="0.24"/>
      <circle cx="66" cy="23" r="6" fill="${foreground}" opacity="0.24"/>
      ${navigation}
      ${bar(188, 80, 196, 20, foreground, 0.92)}
      ${bar(188, 120, 282, 9, foreground, 0.28)}
      ${bar(188, 141, 248, 9, foreground, 0.28)}
      <rect x="188" y="174" width="284" height="198" rx="14" fill="${background}" stroke="${foreground}" stroke-opacity="0.12"/>
      ${bar(210, 202, 52, 11, color, 1)}${bar(272, 202, 92, 11, foreground, 0.7)}
      ${bar(234, 230, 74, 11, foreground, 0.36)}${bar(318, 230, 64, 11, color, 0.6)}
      ${bar(234, 258, 48, 11, foreground, 0.36)}${bar(292, 258, 108, 11, color, 0.6)}
      ${bar(234, 286, 92, 11, foreground, 0.36)}${bar(336, 286, 44, 11, foreground, 0.7)}
      ${bar(210, 314, 30, 11, color, 1)}
      ${bar(210, 342, 118, 11, foreground, 0.2)}`,
    width: 500
  }
}

/** Three floating isometric tiles. */
export const productArt = (context: ArtContext): PresetArt => {
  const { color, foreground, panel } = colors(context)
  const ink = escapeXml(readableOn(context.accent, context.theme))

  const tile = (y: number, fill: string, content = '') => {
    const face = (offset: number, attributes: string) =>
      `<rect x="-104" y="-104" width="208" height="208" rx="40" transform="matrix(0.866 0.5 -0.866 0.5 195 ${y + offset})" ${attributes}/>`

    const sides = (sideColor: string) => [15, 10, 5].map(offset => face(offset, `fill="${sideColor}"`)).join('')

    // Blur and shade whole groups, so tilted edges are never clipped and overlaps do not accumulate.
    return (
      `<g filter="url(#soft)" opacity="0.3">${face(30, 'fill="#000000"')}</g>` +
      `${sides(panel)}${sides(fill)}<g opacity="0.24">${sides('#000000')}</g>` +
      face(0, `fill="${panel}"`) +
      face(0, `fill="${fill}" stroke="${foreground}" stroke-opacity="0.2" stroke-width="1.5"`) +
      `<g transform="matrix(0.866 0.5 -0.866 0.5 195 ${y})">${content}</g>`
    )
  }

  return {
    height: 392,
    svg:
      tile(272, panel) +
      tile(193, panel, `<rect x="-104" y="-104" width="208" height="208" rx="40" fill="${color}" opacity="0.28"/>`) +
      tile(
        114,
        color,
        `<rect x="-58" y="-58" width="116" height="116" rx="26" fill="none" stroke="${ink}" stroke-width="13"/><rect x="-22" y="-22" width="44" height="44" rx="11" fill="${ink}"/>`
      ),
    width: 390
  }
}

/** A calendar page. Copy stays preformatted, so no locale or time zone can change it. */
export const eventArt = (context: ArtContext, event: PresetCardData['event']): PresetArt => {
  const { color, foreground, panel } = colors(context)
  const { canvas, theme } = context
  const month = { letterSpacing: 5, size: 34, weight: 750 }
  const fullDay = event?.day.trim().replaceAll(/\s+/gu, ' ') ?? ''
  const dayWidth = canvas.measure(fullDay, { size: 168, weight: 800 })
  // Ranges such as "24–26" need a smaller face than a single day. Shorten only what would be unreadable.
  const daySize = Math.max(40, Math.min(168, Math.floor((168 * 256) / Math.max(dayWidth, 1))))
  const day = canvas.line(fullDay, { maximumWidth: 260, size: daySize, weight: 800 })

  const details = event
    ? canvas.text(canvas.line(event.month.toUpperCase(), { ...month, maximumWidth: 260 }), {
        ...month,
        align: 'center',
        color: readableOn(context.accent, theme),
        x: 177,
        y: 68
      }) +
      canvas.text(day, {
        align: 'center',
        letterSpacing: -daySize * 0.03,
        size: daySize,
        weight: 800,
        x: 175,
        y: 212 + daySize * 0.36 - (event.time ? 18 : 0)
      }) +
      (event.time
        ? canvas.text(canvas.line(event.time, { maximumWidth: 260, size: 26, weight: 600 }), {
            align: 'center',
            color: theme.muted,
            size: 26,
            weight: 600,
            x: 175,
            y: 314
          })
        : '')
    : Array.from(
        { length: 20 },
        (_, index) =>
          `<rect x="${48 + (index % 5) * 54}" y="${126 + Math.floor(index / 5) * 52}" width="38" height="36" rx="10" fill="${index === 12 ? color : foreground}" opacity="${index === 12 ? 1 : 0.16}"/>`
      ).join('')

  return {
    // The tilted cards reach a few units past the box.
    bleed: 12,
    height: 352,
    svg: `
      <g transform="rotate(7 175 176)"><rect x="16" y="10" width="318" height="336" rx="34" fill="${color}" opacity="0.2"/></g>
      <g transform="rotate(-3 175 176)">
        ${shadow(16, 8, 318, 336, 34)}
        <rect x="16" y="8" width="318" height="336" rx="34" fill="${panel}" stroke="${foreground}" stroke-opacity="0.2"/>
        <path d="M16 96V42a34 34 0 0 1 34-34h250a34 34 0 0 1 34 34v54z" fill="${color}"/>
        ${details}
      </g>`,
    width: 350
  }
}

export const initials = (name: string): string =>
  name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map(word => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase()

/** A round portrait, or initials when the card has no image. */
export const avatarArt = (
  context: ArtContext,
  options: { id: string; image: string | undefined; name: string; size: number }
): string => {
  const { color, panel } = colors(context)
  const { id, image, name, size } = options
  const radius = size / 2

  if (image) {
    return (
      `<clipPath id="${id}"><circle cx="${radius}" cy="${radius}" r="${radius}"/></clipPath>` +
      `<circle cx="${radius}" cy="${radius}" r="${radius}" fill="${panel}"/>` +
      `<image href="${escapeXml(image)}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`
    )
  }

  const fontSize = round(size * 0.38)

  return (
    `<circle cx="${radius}" cy="${radius}" r="${radius}" fill="${color}"/>` +
    context.canvas.text(initials(name), {
      align: 'center',
      color: readableOn(context.accent, context.theme),
      size: fontSize,
      weight: 750,
      x: radius,
      y: radius + fontSize * 0.36
    })
  )
}

export const profileArt = (context: ArtContext, image: string | undefined, name: string): PresetArt => {
  const { color, foreground } = colors(context)

  return {
    // The outer ring, stroke included, reaches 38 units past the box.
    bleed: 38,
    height: 352,
    svg: `
      <circle cx="175" cy="176" r="212" fill="none" stroke="${foreground}" stroke-opacity="0.08" stroke-width="2"/>
      <circle cx="175" cy="176" r="174" fill="none" stroke="${color}" stroke-width="4"/>
      <circle cx="300" cy="55" r="13" fill="${color}"/>
      <g transform="translate(17 18)">${avatarArt(context, { id: 'portrait', image, name, size: 316 })}</g>`,
    width: 350
  }
}

const CODE_PADDING = 30
const CODE_HEADER = 52

/** A code window that picks the largest size at which the snippet fits. */
export const codeArt = (
  context: ArtContext,
  code: NonNullable<PresetCardData['code']>,
  bounds: { height: number; width: number },
  /** Candidate type sizes, largest first. */
  sizes: readonly number[] = [26, 24, 22, 20, 18]
): PresetArt => {
  const { background, color, foreground, panel } = colors(context)
  const { accent, canvas, theme } = context
  const { content, filename } = typeof code === 'string' ? { content: code, filename: undefined } : code
  const source = codeLines(content)
  const usableWidth = bounds.width - CODE_PADDING * 2
  const usableHeight = bounds.height - CODE_HEADER - CODE_PADDING * 2 + 8
  let size = sizes.at(-1) ?? 18

  for (const candidate of sizes) {
    size = candidate

    const widest = Math.max(...source.map(line => canvas.measure(line, { code: true, size: candidate, weight: 500 })))

    if (widest <= usableWidth && source.length * candidate * 1.55 <= usableHeight) break
  }

  const leading = size * 1.55
  const advance = canvas.measure('0'.repeat(100), { code: true, size, weight: 500 }) / 100
  const visible = Math.max(1, Math.floor(usableHeight / leading))
  const lines = source.length > visible ? [...source.slice(0, visible - 1), '…'] : source
  const columns = Math.floor(usableWidth / advance)
  const height = round(CODE_HEADER + CODE_PADDING * 2 - 8 + Math.max(lines.length, 3) * leading)

  const paint = {
    comment: { color: theme.muted, opacity: 0.8, weight: 450 },
    keyword: { color: accent, weight: 700 },
    plain: { color: theme.foreground, weight: 500 },
    punctuation: { color: theme.muted, weight: 500 },
    string: { color: accent, opacity: 0.82, weight: 500 }
  } as const

  const rows = lines
    .map((line, row) => {
      const characters = Array.from(line)
      const shown = characters.length > columns ? `${characters.slice(0, columns - 1).join('')}…` : line

      return tokenizeLine(shown)
        .map(token =>
          canvas.text(token.value, {
            ...paint[token.kind],
            code: true,
            size,
            x: CODE_PADDING + token.column * advance,
            y: CODE_HEADER + CODE_PADDING + size * 0.78 + row * leading
          })
        )
        .join('')
    })
    .join('')

  const title = filename
    ? canvas.text(canvas.line(filename, { code: true, maximumWidth: bounds.width - 220, size: 18, weight: 500 }), {
        align: 'center',
        code: true,
        color: theme.muted,
        size: 18,
        x: bounds.width / 2,
        y: 33
      })
    : ''

  return {
    height,
    svg: `
      ${shadow(0, 0, bounds.width, height, 22)}
      <rect width="${bounds.width}" height="${height}" rx="22" fill="${panel}" stroke="${foreground}" stroke-opacity="0.2"/>
      <path d="M1 ${CODE_HEADER}h${bounds.width - 2}V${height - 22}a21 21 0 0 1-21 21H22a21 21 0 0 1-21-21z" fill="${background}" opacity="0.55"/>
      <circle cx="30" cy="26" r="7" fill="${color}"/>
      <circle cx="53" cy="26" r="7" fill="${foreground}" opacity="0.24"/>
      <circle cx="76" cy="26" r="7" fill="${foreground}" opacity="0.24"/>
      ${title}${rows}`,
    width: bounds.width
  }
}
