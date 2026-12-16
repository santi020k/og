import { articleArt, avatarArt, codeArt, docsArt, eventArt, type PresetArt, productArt, profileArt } from './preset-art.js'
import { CONTENT_TOP, escapeXml, MARGIN, type PresetCanvas, round } from './preset-canvas.js'
import type { PresetTheme } from './preset-themes.js'
import type {
  PresetBrand,
  PresetCardData,
  PresetImagePresentation,
  PresetPattern,
  PresetVariant
} from './preset-types.js'

const SLOT = { height: 352, width: 350, x: 778, y: 156 } as const
const COLUMN = 640
/** Extra height from which artwork stacks above the copy instead of beside it. */
const STACK_FROM = 380
const STACKED_COPY = 400
const FOOTER_HEIGHT = 98
const DETAILED_FOOTER_HEIGHT = 118

export interface LayoutScene {
  accent: string
  avatar: string | undefined
  brand: PresetBrand
  canvas: PresetCanvas
  data: PresetCardData
  domain: string | undefined
  height: number
  image: string | undefined
  logo: string | undefined
  /** The header sits on a full-bleed backdrop and needs the strongest text color. */
  onImage: boolean
  presentation: Required<PresetImagePresentation>
  /** A custom decoration replaces the artwork while keeping its column free. */
  suppressArt: boolean
  theme: PresetTheme
  width: number
}

interface PlacedArt extends PresetArt {
  /** Distance from the canvas's left edge at the default aspect ratio. */
  x: number
  y: number
}

const fullSizes = (scene: LayoutScene): readonly number[] => (
  scene.height > 900 ? [116, 104, 92, 80, 68, 60] : [92, 80, 72, 64, 56]
)

const footerDetails = (data: PresetCardData, creditsAuthor = false): string[] => [
  creditsAuthor ? undefined : data.author?.role,
  ...(data.meta ?? [data.event?.location])
].filter((value): value is string => Boolean(value))

const contentBottom = (scene: LayoutScene): number => (
  scene.height - (scene.data.author || footerDetails(scene.data).length ? DETAILED_FOOTER_HEIGHT : FOOTER_HEIGHT)
)

const fullCopy = (scene: LayoutScene): string => scene.canvas.copy({
  bottom: contentBottom(scene),
  sizes: fullSizes(scene),
  top: CONTENT_TOP,
  width: scene.width - MARGIN * 2 - 60,
  x: MARGIN
})

/** Copy beside artwork on wide canvases, below it on square and portrait ones. */
const splitLayout = (scene: LayoutScene, art: PlacedArt, column = COLUMN, sizes?: readonly number[]): string => {
  const extraHeight = scene.height - 630
  const bottom = contentBottom(scene)

  if (extraHeight >= STACK_FROM) {
    const copyTop = bottom - STACKED_COPY
    const scale = round(Math.min((scene.width - MARGIN * 2) / art.width, (copyTop - 40 - CONTENT_TOP) / art.height))

    const visual = scene.suppressArt ?
      '' :
      `<g transform="translate(${MARGIN} ${CONTENT_TOP}) scale(${scale})">${art.svg}</g>`

    return visual + scene.canvas.copy({
      bottom,
      position: 'bottom',
      sizes: [80, 72, 64, 56, 48],
      top: copyTop,
      width: scene.width - MARGIN * 2,
      x: MARGIN
    })
  }

  const x = round(art.x + scene.width - 1200)
  const y = round(art.y + extraHeight / 2)
  const visual = scene.suppressArt ? '' : `<g transform="translate(${x} ${y})">${art.svg}</g>`

  return visual + scene.canvas.copy({
    bottom,
    top: CONTENT_TOP,
    width: column + scene.width - 1200,
    x: MARGIN,
    ...(sizes ? { sizes } : {})
  })
}

const centered = (art: PresetArt, x: number): PlacedArt => ({
  ...art,
  x,
  // Tall artwork stays clear of the header and may run off the bottom edge instead.
  y: round(Math.max(CONTENT_TOP, SLOT.y + (SLOT.height - art.height) / 2))
})

/** The shared visual slot. Its coordinates are public, because custom decorations align to them. */
const imageArt = (scene: LayoutScene, image: string): PlacedArt => {
  const { background, fit, padding } = scene.presentation
  const size = { height: SLOT.height - padding * 2, width: SLOT.width - padding * 2 }
  const frame = `x="${SLOT.x}" y="${SLOT.y}" width="${SLOT.width}" height="${SLOT.height}" rx="40"`

  return {
    ...SLOT,
    svg: `<g transform="translate(${-SLOT.x} ${-SLOT.y})"><clipPath id="visual"><rect ${frame}/></clipPath>` +
      `<g clip-path="url(#visual)"><rect ${frame} fill="${escapeXml(background)}"/>` +
      `<image href="${escapeXml(image)}" x="${SLOT.x + padding}" y="${SLOT.y + padding}" width="${size.width}" height="${size.height}" preserveAspectRatio="xMidYMid ${fit === 'contain' ? 'meet' : 'slice'}"/></g>` +
      `<rect ${frame} fill="none" stroke="${escapeXml(scene.theme.foreground)}" stroke-opacity="0.16"/></g>`
  }
}

const statsLayout = (scene: LayoutScene): string => {
  const stats = scene.data.stats?.slice(0, 4) ?? []

  if (!stats.length) return fullCopy(scene)

  const { accent, canvas, theme } = scene
  const bottom = contentBottom(scene)
  const rowTop = bottom - 138
  const gap = 36
  const column = (scene.width - MARGIN * 2 - gap * (stats.length - 1)) / stats.length
  let size = 88

  for (const candidate of [88, 76, 66, 56, 46, 38, 32]) {
    size = candidate

    const tracking = { letterSpacing: candidate * -0.03, size: candidate, weight: 750 }

    if (stats.every(stat => canvas.measure(stat.value, tracking) <= column - 28)) break
  }

  const figures = stats.map((stat, index) => {
    const x = round(MARGIN + index * (column + gap))
    const style = { letterSpacing: size * -0.03, size, weight: 750 }
    const label = { size: 24, weight: 500 }
    const maximumWidth = column - 28

    return `<rect x="${x}" y="${rowTop + 4}" width="4" height="128" rx="2" fill="${escapeXml(accent)}" opacity="${index ? 0.3 : 1}"/>` +
      canvas.text(canvas.line(stat.value, { ...style, maximumWidth }), { ...style, x: x + 28, y: rowTop + 80 }) +
      canvas.text(canvas.line(stat.label, { ...label, maximumWidth }), {
        ...label, color: theme.muted, x: x + 28, y: rowTop + 124
      })
  }).join('')

  return canvas.copy({
    bottom: rowTop - 34,
    maximumDescriptionLines: 1,
    maximumTitleLines: 2,
    sizes: scene.height > 900 ? [92, 80, 68, 60, 52] : [68, 60, 52, 46, 40],
    top: CONTENT_TOP,
    width: scene.width - MARGIN * 2,
    x: MARGIN
  }) + figures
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

  const quote = lines.map((value, index) => canvas.text(value, {
    letterSpacing: size * -0.018,
    size,
    weight: 650,
    x: MARGIN,
    y: top + 72 + size * 0.88 + index * size * 1.16
  })).join('')

  if (!data.author) return mark + quote

  const creditTop = round(top + 72 + textHeight + 32)
  const name = { size: 27, weight: 700 }

  return `${mark}${quote}<g transform="translate(${MARGIN} ${creditTop})">${avatarArt(scene, { id: 'avatar', image: scene.avatar, name: data.author.name, size: 72 })}</g>` +
    canvas.text(canvas.line(data.author.name, { ...name, maximumWidth: width - 100 }), {
      ...name, x: MARGIN + 94, y: creditTop + (data.author.role ? 31 : 46)
    }) +
    canvas.text(canvas.line(data.author.role ?? '', { maximumWidth: width - 100, size: 23 }), { color: theme.muted, size: 23, x: MARGIN + 94, y: creditTop + 62 })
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

  const picture = image ?
    `<image href="${escapeXml(image)}" width="${round(width)}" height="${round(height)}" preserveAspectRatio="xMidYMid ${presentation.fit === 'contain' ? 'meet' : 'slice'}"/>` :
    HAZE.map(({ opacity, radius, x, y }, index) => (
      `<radialGradient id="haze-${index}"><stop stop-color="${color}" stop-opacity="${opacity}"/><stop offset="0.5" stop-color="${color}" stop-opacity="${round(opacity * 0.36)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>` +
      `<circle cx="${round(width * x)}" cy="${round(height * y)}" r="${radius}" fill="url(#haze-${index})"/>`
    )).join('')

  return `${picture}<linearGradient id="scrim" x2="0" y2="1">` +
    [[0, 0.66], [0.16, 0.42], [0.3, 0.32], [0.44, 0.46], [0.6, 0.76], [0.78, 0.92], [1, 0.97]]
      .map(([offset = 0, opacity = 0]) => `<stop offset="${offset}" stop-color="${background}" stop-opacity="${opacity}"/>`)
      .join('') + '</linearGradient>' +
      `<rect width="${round(width)}" height="${round(height)}" fill="url(#scrim)"/>`
}

const codeLayout = (scene: LayoutScene): string => {
  const { code } = scene.data

  if (!code) return scene.image ? splitLayout(scene, imageArt(scene, scene.image)) : fullCopy(scene)

  const stacked = scene.height - 630 >= STACK_FROM

  const bounds = stacked ?
    { height: contentBottom(scene) - STACKED_COPY - 40 - CONTENT_TOP, width: 1056 } :
    { height: 408, width: 560 }

  return splitLayout(scene, centered(codeArt(scene, code, bounds), 568), 450, [56, 50, 44, 38])
}

export interface FooterOptions {
  /** The layout credits the author itself, so the footer leaves them out. */
  creditsAuthor?: boolean
  /** No artwork reaches the bottom edge, so the footer can use the full width. */
  wide?: boolean
}

interface BuiltInLayout {
  backdrop?: (scene: LayoutScene) => string
  footer?: FooterOptions
  label: string
  pattern: PresetPattern
  render: (scene: LayoutScene) => string
}

/** Use the card image when there is one, and the preset's own artwork otherwise. */
const illustrated = (art: (scene: LayoutScene) => PresetArt, x: number, column?: number) => (
  (scene: LayoutScene): string => (
    scene.image ?
      splitLayout(scene, imageArt(scene, scene.image)) :
      splitLayout(scene, centered(art(scene), x), column)
  )
)

export const builtInLayouts: Readonly<Record<PresetVariant, BuiltInLayout>> = {
  article: { label: 'Article', pattern: 'none', render: illustrated(articleArt, 766) },
  code: { label: 'Code', pattern: 'dots', render: codeLayout },
  cover: { backdrop: coverBackdrop, footer: { wide: true }, label: 'Featured', pattern: 'none', render: coverLayout },
  docs: { label: 'Documentation', pattern: 'grid', render: illustrated(docsArt, 752, 620) },
  event: { label: 'Event', pattern: 'none', render: illustrated(scene => eventArt(scene, scene.data.event), SLOT.x) },
  product: { label: 'Product', pattern: 'none', render: illustrated(productArt, 752) },
  profile: {
    label: 'Profile',
    pattern: 'none',
    render: scene => splitLayout(
      scene,
      centered(profileArt(scene, scene.image ?? scene.avatar, scene.data.title), SLOT.x)
    )
  },
  quote: { footer: { creditsAuthor: true, wide: true }, label: 'Quote', pattern: 'dots', render: quoteLayout },
  simple: {
    label: 'Open Graph',
    pattern: 'rings',
    render: scene => scene.image ? splitLayout(scene, imageArt(scene, scene.image)) : fullCopy(scene)
  },
  stats: { footer: { wide: true }, label: 'By the numbers', pattern: 'grid', render: statsLayout }
}

export const renderPattern = (scene: LayoutScene, pattern: PresetPattern): string => {
  const { accent, theme } = scene
  const width = round(scene.width)
  const height = round(scene.height)
  const foreground = escapeXml(theme.foreground)

  if (pattern === 'none') return ''

  if (pattern === 'rings') {
    const rings = [150, 250, 360, 480, 610].map((radius, index) => (
      `<circle cx="${width - 30}" cy="${height - 10}" r="${radius}" stroke-opacity="${round(0.34 - index * 0.06)}"/>`
    )).join('')

    return `<g fill="none" stroke="${escapeXml(accent)}" stroke-width="2">${rings}</g>` +
      `<circle cx="${width - 30}" cy="${height - 10}" r="62" fill="${escapeXml(accent)}"/>`
  }

  const tile = pattern === 'grid' ?
    `<pattern id="texture" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0v48" fill="none" stroke="${foreground}" stroke-opacity="0.11"/></pattern>` :
    `<pattern id="texture" width="30" height="30" patternUnits="userSpaceOnUse"><circle cx="15" cy="15" r="1.7" fill="${foreground}" fill-opacity="0.24"/></pattern>`

  return `${tile}<radialGradient id="fade" cx="100%" cy="0%" r="105%"><stop stop-color="#ffffff"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>` +
    `<mask id="reveal"><rect width="${width}" height="${height}" fill="url(#fade)"/></mask>` +
    `<rect width="${width}" height="${height}" fill="url(#texture)" mask="url(#reveal)"/>`
}

export const renderHeader = (scene: LayoutScene): string => {
  const { accent, brand, canvas, domain, logo, theme, width } = scene
  const name = { letterSpacing: -0.3, size: 27, weight: 650 }

  const mark = logo ?
    `<image href="${escapeXml(logo)}" x="${MARGIN}" y="62" width="42" height="42" preserveAspectRatio="xMidYMid meet"/>` :
    `<g transform="translate(${MARGIN} 62)">${avatarArt({ accent, canvas, theme }, { id: 'mark', image: undefined, name: Array.from(brand.name.trim())[0] ?? '', size: 42 })}</g>`

  return mark +
    canvas.text(canvas.line(brand.name, { ...name, maximumWidth: domain ? width - 560 : width - 210 }), {
      ...name, x: 128, y: 92.5
    }) +
    (domain ?
      canvas.text(canvas.line(domain, { maximumWidth: 330, size: 22 }), { align: 'right', color: scene.onImage ? theme.foreground : theme.muted, size: 22, x: width - MARGIN, y: 91 }) :
      '')
}

/** Author and details, or a short accent when the card has neither. */
export const renderFooter = (
  scene: LayoutScene,
  { creditsAuthor = false, wide = false }: FooterOptions = {}
): string => {
  const { canvas, data, theme } = scene
  const author = creditsAuthor ? undefined : data.author
  const baseline = round(scene.height - 54)
  const details = footerDetails(data, creditsAuthor)

  // The credit already closes the card, so it needs no accent of its own.
  if (creditsAuthor && data.author && !details.length) return ''

  if (!author && !details.length) {
    return `<rect x="${MARGIN}" y="${round(scene.height - 58)}" width="64" height="8" rx="4" fill="${escapeXml(scene.accent)}"/>`
  }

  // The artwork can reach the bottom edge, so the footer keeps to the copy column.
  const maximumWidth = wide || scene.height - 630 >= STACK_FROM ? scene.width - MARGIN * 2 : COLUMN
  let x = MARGIN
  let output = ''

  if (author) {
    const name = { size: 23, weight: 650 }
    const nameWidth = details.length ? maximumWidth * 0.5 : maximumWidth - 56
    const label = canvas.line(author.name, { ...name, maximumWidth: nameWidth })

    output += `<g transform="translate(${x} ${baseline - 29})">${avatarArt(scene, { id: 'avatar', image: scene.avatar, name: author.name, size: 42 })}</g>` +
      canvas.text(label, { ...name, x: x + 56, y: baseline })

    x += 56 + canvas.measure(label, name) + 18
  }

  return output + canvas.text(canvas.line(details.join('  ·  '), { maximumWidth: MARGIN + maximumWidth - x, size: 22 }), {
    color: theme.muted, size: 22, x, y: baseline
  })
}
