import {
  articleArt,
  avatarArt,
  codeArt,
  docsArt,
  eventArt,
  type PresetArt,
  productArt,
  profileArt
} from './preset-art.js'
import { CONTENT_TOP, escapeXml, fitSize, MARGIN, round } from './preset-canvas.js'
import {
  bentoLayout,
  chartLayout,
  compareLayout,
  posterLayout,
  releaseLayout,
  SCREENSHOT_COLUMN,
  screenshotBackdrop,
  screenshotLayout
} from './preset-features.js'
import {
  centered,
  contentBottom,
  FOOTER_HEIGHT,
  type FooterOptions,
  fullCopy,
  imageArt,
  isStacked,
  type LayoutScene,
  limitItems,
  SLOT,
  splitLayout,
  stackedLayout
} from './preset-frame.js'
import { shiftHue } from './preset-themes.js'
import type { PresetPattern, PresetVariant } from './preset-types.js'

const statsLayout = (scene: LayoutScene): string => {
  const stats = limitItems(scene, scene.data.stats, { field: 'stats', layout: 'stats', limit: 4 })

  if (!stats.length) return fullCopy(scene)

  const { accent, canvas, theme } = scene
  const bottom = contentBottom(scene)
  const rowTop = bottom - 138
  const gap = 36
  const column = (scene.width - MARGIN * 2 - gap * (stats.length - 1)) / stats.length

  const size = fitSize([88, 76, 66, 56, 46, 38, 32], 22, column - 28, candidate =>
    Math.max(
      ...stats.map(stat =>
        canvas.measure(stat.value, { letterSpacing: candidate * -0.03, size: candidate, weight: 750 })
      )
    )
  )

  const figures = stats
    .map((stat, index) => {
      const x = round(MARGIN + index * (column + gap))
      const style = { letterSpacing: size * -0.03, size, weight: 750 }
      const label = { size: 24, weight: 500 }
      const maximumWidth = column - 28

      return (
        `<rect x="${x}" y="${rowTop + 4}" width="4" height="128" rx="2" fill="${escapeXml(accent)}" opacity="${index ? 0.3 : 1}"/>` +
        canvas.text(canvas.line(stat.value, { ...style, maximumWidth }), { ...style, x: x + 28, y: rowTop + 80 }) +
        canvas.text(canvas.line(stat.label, { ...label, maximumWidth }), {
          ...label,
          color: theme.muted,
          x: x + 28,
          y: rowTop + 124
        })
      )
    })
    .join('')

  return (
    canvas.copy({
      bottom: rowTop - 34,
      maximumDescriptionLines: 1,
      maximumTitleLines: 2,
      sizes: scene.height > 900 ? [92, 80, 68, 60, 52] : [68, 60, 52, 46, 40],
      top: CONTENT_TOP,
      width: scene.width - MARGIN * 2,
      x: MARGIN
    }) + figures
  )
}

const quoteLayout = (scene: LayoutScene): string => {
  const { accent, canvas, data, theme } = scene
  const bottom = scene.height - FOOTER_HEIGHT
  const width = scene.width - MARGIN * 2
  let size = 0
  let lines: string[] = []
  const creditHeight = data.author ? 104 : 0
  const closing = data.author && !data.meta?.length ? 40 : 0
  const available = bottom + closing - CONTENT_TOP - 72 - creditHeight

  for (const candidate of scene.height > 900 ? [92, 80, 68, 60, 52] : [68, 60, 54, 48, 42]) {
    size = candidate

    lines = canvas.wrap(data.title, {
      balance: true,
      letterSpacing: size * -0.018,
      maximumLines: Math.max(1, Math.floor(available / (candidate * 1.16))),
      maximumWidth: width,
      size,
      weight: 650
    })

    if (!lines.at(-1)?.endsWith('…')) break
  }

  const textHeight = lines.length * size * 1.16
  const top = CONTENT_TOP + Math.max(0, available - textHeight) / 2
  const mark = `<path transform="translate(${MARGIN} ${round(top)})" d="M0 50V30C0 12 10 2 28 0v13c-8 2-12 7-12 15h12v22zm38 0V30C38 12 48 2 66 0v13c-8 2-12 7-12 15h12v22z" fill="${escapeXml(accent)}"/>`

  const quote = lines
    .map((value, index) =>
      canvas.text(value, {
        letterSpacing: size * -0.018,
        size,
        weight: 650,
        x: MARGIN,
        y: top + 72 + size * 0.88 + index * size * 1.16
      })
    )
    .join('')

  if (!data.author) return mark + quote

  const creditTop = round(top + 72 + textHeight + 32)
  const name = { size: 27, weight: 700 }

  return (
    `${mark}${quote}<g transform="translate(${MARGIN} ${creditTop})">${avatarArt(scene, { id: 'avatar', image: scene.avatar, name: data.author.name, size: 72 })}</g>` +
    canvas.text(canvas.line(data.author.name, { ...name, maximumWidth: width - 100 }), {
      ...name,
      x: MARGIN + 94,
      y: creditTop + (data.author.role ? 31 : 46)
    }) +
    canvas.text(canvas.line(data.author.role ?? '', { maximumWidth: width - 100, size: 23 }), {
      color: theme.muted,
      size: 23,
      x: MARGIN + 94,
      y: creditTop + 62
    })
  )
}

const coverLayout = (scene: LayoutScene): string => {
  const { canvas, height, width } = scene

  return canvas.copy({
    bottom: contentBottom(scene),
    position: 'bottom',
    sizes: height > 900 ? [104, 92, 80, 68, 60] : [84, 74, 66, 58, 50],
    top: CONTENT_TOP,
    width: width - MARGIN * 2 - 60,
    x: MARGIN
  })
}

const HAZE = [
  { opacity: 0.9, radius: 620, x: 0.86, y: 0.1 },
  { opacity: 0.5, radius: 520, x: 0.4, y: -0.15 },
  { opacity: 0.4, radius: 420, x: 1.02, y: 0.8 }
] as const

/** Full-bleed image under a scrim of the theme background, so copy stays readable on any photo. */
const coverBackdrop = (scene: LayoutScene): string => {
  const { accent, height, image, presentation, theme, width } = scene
  const background = escapeXml(theme.background)
  const color = escapeXml(accent)

  const picture = image
    ? `<image href="${escapeXml(image)}" width="${round(width)}" height="${round(height)}" preserveAspectRatio="xMidYMid ${presentation.fit === 'contain' ? 'meet' : 'slice'}"/>`
    : HAZE.map(
        ({ opacity, radius, x, y }, index) =>
          `<radialGradient id="haze-${index}"><stop stop-color="${color}" stop-opacity="${opacity}"/><stop offset="0.5" stop-color="${color}" stop-opacity="${round(opacity * 0.36)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>` +
          `<circle cx="${round(width * x)}" cy="${round(height * y)}" r="${radius}" fill="url(#haze-${index})"/>`
      ).join('')

  return (
    `${picture}<linearGradient id="scrim" x2="0" y2="1">` +
    [
      [0, 0.66],
      [0.16, 0.42],
      [0.3, 0.32],
      [0.44, 0.46],
      [0.6, 0.76],
      [0.78, 0.92],
      [1, 0.97]
    ]
      .map(
        ([offset = 0, opacity = 0]) => `<stop offset="${offset}" stop-color="${background}" stop-opacity="${opacity}"/>`
      )
      .join('') +
    '</linearGradient>' +
    `<rect width="${round(width)}" height="${round(height)}" fill="url(#scrim)"/>`
  )
}

const STACKED_CODE_SIZES = [44, 40, 36, 32, 28, 26, 24, 22, 20, 18] as const

const codeLayout = (scene: LayoutScene): string => {
  const { code } = scene.data

  if (!code) return scene.image ? splitLayout(scene, imageArt(scene, scene.image)) : fullCopy(scene)

  // Below the copy the window spans the canvas, so its type can grow with it.
  if (isStacked(scene)) return stackedLayout(scene, room => codeArt(scene, code, room, STACKED_CODE_SIZES))

  return splitLayout(scene, centered(codeArt(scene, code, { height: 408, width: 560 }), 568), 450, [56, 50, 44, 38])
}

interface BuiltInLayout {
  backdrop?: (scene: LayoutScene) => string
  /** False when the layout draws its own footer. */
  footer?: FooterOptions | false
  /** False when the layout draws its own header. */
  header?: false
  /** Default badge. Empty for layouts whose content needs the space. */
  label: string
  pattern: PresetPattern
  render: (scene: LayoutScene) => string
}

/** Use the card image when there is one, and the preset's own artwork otherwise. */
const illustrated =
  (art: (scene: LayoutScene) => PresetArt, x: number, column?: number) =>
  (scene: LayoutScene): string =>
    scene.image ? splitLayout(scene, imageArt(scene, scene.image)) : splitLayout(scene, centered(art(scene), x), column)

export const builtInLayouts: Readonly<Record<PresetVariant, BuiltInLayout>> = {
  article: { label: 'Article', pattern: 'none', render: illustrated(articleArt, 766) },
  bento: { footer: false, header: false, label: '', pattern: 'none', render: bentoLayout },
  chart: { footer: { quiet: true, wide: true }, label: '', pattern: 'none', render: chartLayout },
  code: { label: 'Code', pattern: 'dots', render: codeLayout },
  compare: { footer: { quiet: true, wide: true }, label: '', pattern: 'none', render: compareLayout },
  cover: { backdrop: coverBackdrop, footer: { wide: true }, label: 'Featured', pattern: 'none', render: coverLayout },
  docs: { label: 'Documentation', pattern: 'grid', render: illustrated(docsArt, 752, 620) },
  event: { label: 'Event', pattern: 'none', render: illustrated(scene => eventArt(scene, scene.data.event), SLOT.x) },
  poster: { footer: { domain: true, wide: true }, label: '', pattern: 'beams', render: posterLayout },
  product: { label: 'Product', pattern: 'none', render: illustrated(productArt, 752) },
  profile: {
    label: 'Profile',
    pattern: 'none',
    render: scene =>
      splitLayout(scene, centered(profileArt(scene, scene.image ?? scene.avatar, scene.data.title), SLOT.x))
  },
  quote: { footer: { creditsAuthor: true, wide: true }, label: 'Quote', pattern: 'dots', render: quoteLayout },
  release: { label: 'Release', pattern: 'none', render: releaseLayout },
  screenshot: {
    backdrop: screenshotBackdrop,
    footer: { column: SCREENSHOT_COLUMN },
    label: 'Website',
    pattern: 'none',
    render: screenshotLayout
  },
  simple: {
    label: 'Open Graph',
    pattern: 'rings',
    render: scene => (scene.image ? splitLayout(scene, imageArt(scene, scene.image)) : fullCopy(scene))
  },
  stats: { footer: { wide: true }, label: 'By the numbers', pattern: 'grid', render: statsLayout }
}

const BEAM_WIDTH = 48

/** Light behind fluted glass. Elsewhere than on a poster it stays faint, so copy and artwork lead. */
const beamsPattern = (scene: LayoutScene, strong: boolean): string => {
  const { accent, theme } = scene
  const width = round(scene.width)
  const height = round(scene.height)
  const background = escapeXml(theme.background)
  const foreground = escapeXml(theme.foreground)
  const size = Math.min(scene.width, scene.height * 1.6)

  const lights = [
    { color: shiftHue(accent, -35), radius: 0.36, x: 0.42, y: -0.06 },
    { color: accent, radius: 0.44, x: 0.72, y: 0.08 },
    { color: shiftHue(accent, 60), radius: 0.32, x: 0.96, y: 0.5 }
  ]
    .map(
      ({ color, radius, x, y }, index) =>
        `<radialGradient id="beam-${index}"><stop stop-color="${escapeXml(color)}"/><stop offset="0.45" stop-color="${escapeXml(color)}" stop-opacity="0.72"/><stop offset="1" stop-color="${escapeXml(color)}" stop-opacity="0"/></radialGradient>` +
        `<circle cx="${round(scene.width * x)}" cy="${round(scene.height * y)}" r="${round(size * radius)}" fill="url(#beam-${index})"/>`
    )
    .join('')

  const cover = (fill: string) => `<rect width="${width}" height="${height}" fill="url(#${fill})"/>`

  return (
    `<g opacity="${strong ? 1 : 0.4}">${lights}` +
    `<linearGradient id="flute"><stop stop-color="${background}" stop-opacity="0.62"/><stop offset="0.7" stop-color="${background}" stop-opacity="0"/><stop offset="0.71" stop-color="${foreground}" stop-opacity="0"/><stop offset="0.96" stop-color="${foreground}" stop-opacity="0.16"/><stop offset="1" stop-color="${background}" stop-opacity="0.62"/></linearGradient>` +
    `<pattern id="texture" width="${BEAM_WIDTH}" height="${height}" patternUnits="userSpaceOnUse"><rect width="${BEAM_WIDTH}" height="${height}" fill="url(#flute)"/></pattern>` +
    `${cover('texture')}</g>` +
    `<linearGradient id="fade" x2="0" y2="1"><stop offset="0.1" stop-color="${background}" stop-opacity="0"/><stop offset="0.78" stop-color="${background}"/></linearGradient>` +
    cover('fade')
  )
}

export const renderPattern = (scene: LayoutScene, pattern: PresetPattern, strong = false): string => {
  const { accent, theme } = scene
  const width = round(scene.width)
  const height = round(scene.height)
  const foreground = escapeXml(theme.foreground)

  if (pattern === 'none') return ''

  if (pattern === 'beams') return beamsPattern(scene, strong)

  if (pattern === 'rings') {
    const rings = [150, 250, 360, 480, 610]
      .map(
        (radius, index) =>
          `<circle cx="${width - 30}" cy="${height - 10}" r="${radius}" stroke-opacity="${round(0.34 - index * 0.06)}"/>`
      )
      .join('')

    return (
      `<g fill="none" stroke="${escapeXml(accent)}" stroke-width="2">${rings}</g>` +
      `<circle cx="${width - 30}" cy="${height - 10}" r="62" fill="${escapeXml(accent)}"/>`
    )
  }

  const tile =
    pattern === 'grid'
      ? `<pattern id="texture" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0v48" fill="none" stroke="${foreground}" stroke-opacity="0.11"/></pattern>`
      : `<pattern id="texture" width="30" height="30" patternUnits="userSpaceOnUse"><circle cx="15" cy="15" r="1.7" fill="${foreground}" fill-opacity="0.24"/></pattern>`

  return (
    `${tile}<radialGradient id="fade" cx="100%" cy="0%" r="105%"><stop stop-color="#ffffff"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>` +
    `<mask id="reveal"><rect width="${width}" height="${height}" fill="url(#fade)"/></mask>` +
    `<rect width="${width}" height="${height}" fill="url(#texture)" mask="url(#reveal)"/>`
  )
}
