import { avatarArt, type PresetArt } from './preset-art.js'
import { CONTENT_TOP, escapeXml, MARGIN, type PresetCanvas, round } from './preset-canvas.js'
import type { PresetTheme } from './preset-themes.js'
import type {
  PresetBrand,
  PresetCardData,
  PresetDroppedItemsWarning,
  PresetImagePresentation,
  PresetVariant
} from './preset-types.js'

export const SLOT = { height: 352, width: 350, x: 778, y: 156 } as const
export const COLUMN = 640
/** Extra height from which artwork stacks above the copy instead of beside it. */
export const STACK_FROM = 380
export const STACKED_COPY = 400
export const FOOTER_HEIGHT = 98

const DETAILED_FOOTER_HEIGHT = 118
/** Canvases at least this tall, such as 9:16 stories, get larger copy below their artwork. */
const TALL_FROM = 1800
const TALL_COPY = 680
/** Space between stacked artwork and the copy below it. */
const ART_GAP = 56

export type DroppedItems = Omit<PresetDroppedItemsWarning, 'message' | 'outputPath' | 'type'>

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
  /** A canvas with other colors, for copy on an accent surface. */
  paint: (colors: { accent: string; theme: PresetTheme }) => PresetCanvas
  presentation: Required<PresetImagePresentation>
  /** A custom decoration replaces the artwork while keeping its column free. */
  suppressArt: boolean
  theme: PresetTheme
  /** Report items a layout leaves out. */
  warn: (dropped: DroppedItems) => void
  width: number
}

/** The first items of a card field, with a warning for any the layout has no room for. */
export const limitItems = <T>(
  scene: LayoutScene,
  items: readonly T[] | undefined,
  details: { field: string; layout: PresetVariant; limit: number }
): T[] => {
  if (!items) return []

  if (items.length > details.limit) scene.warn({ ...details, dropped: items.length - details.limit })

  return items.slice(0, details.limit)
}

export interface PlacedArt extends PresetArt {
  /** Distance from the canvas's left edge at the default aspect ratio. */
  x: number
  y: number
}

export const fullSizes = (scene: LayoutScene): readonly number[] =>
  scene.height > 900 ? [116, 104, 92, 80, 68, 60] : [92, 80, 72, 64, 56]

const footerDetails = (data: PresetCardData, creditsAuthor = false): string[] =>
  [creditsAuthor ? undefined : data.author?.role, ...(data.meta ?? [data.event?.location])].filter(
    (value): value is string => Boolean(value)
  )

export const contentBottom = (scene: LayoutScene): number =>
  scene.height - (scene.data.author || footerDetails(scene.data).length ? DETAILED_FOOTER_HEIGHT : FOOTER_HEIGHT)

export const hasDetails = (scene: LayoutScene): boolean =>
  Boolean(scene.data.author) || footerDetails(scene.data).length > 0

/** Square and portrait canvases have room to stack artwork above the copy. */
export const isStacked = (scene: LayoutScene): boolean => scene.height - 630 >= STACK_FROM

export const isTall = (scene: LayoutScene): boolean => scene.height >= TALL_FROM

/** Title sizes for copy below artwork. A story is read at the size of a phone, so its titles grow. */
export const stackedSizes = (scene: LayoutScene): readonly number[] =>
  isTall(scene) ? [112, 100, 88, 80, 72, 64, 56] : [80, 72, 64, 56, 48]

/** Most height the copy may take below artwork. */
export const stackedCopyHeight = (scene: LayoutScene): number => (isTall(scene) ? TALL_COPY : STACKED_COPY)

/** Badge and description grow with the larger titles of a tall canvas. */
export const stackedScale = (scene: LayoutScene): number => (isTall(scene) ? 1.3 : 1)

export interface ArtRoom {
  height: number
  width: number
  x: number
  y: number
}

/** Copy at the foot of a square or portrait canvas, and the room its measured height leaves above it. */
export const stackedCopy = (scene: LayoutScene) => {
  const bottom = contentBottom(scene)
  const width = scene.width - MARGIN * 2

  const copy = scene.canvas.block({
    bottom,
    position: 'bottom',
    scale: stackedScale(scene),
    sizes: stackedSizes(scene),
    top: bottom - stackedCopyHeight(scene),
    width,
    x: MARGIN
  })

  const top = bottom - copy.height
  const room: ArtRoom = { height: top - ART_GAP - CONTENT_TOP, width, x: MARGIN, y: CONTENT_TOP }

  return { copy: copy.svg, room, top }
}

/** Scale artwork to fill the room and center it, counting whatever it draws past its box. */
export const placeInRoom = (art: PresetArt, room: ArtRoom): string => {
  const bleed = art.bleed ?? 0
  const width = art.width + bleed * 2
  const height = art.height + bleed * 2
  // Round down, so the artwork never outgrows the room.
  const scale = Math.floor(Math.min(room.width / width, room.height / height) * 100) / 100
  const x = round(room.x + (room.width - width * scale) / 2 + bleed * scale)
  const y = round(room.y + (room.height - height * scale) / 2 + bleed * scale)

  return `<g transform="translate(${x} ${y}) scale(${scale})">${art.svg}</g>`
}

/** Artwork centered above copy that sits on the footer. The artwork can depend on the room it gets. */
export const stackedLayout = (scene: LayoutScene, art: (room: ArtRoom) => PresetArt): string => {
  const { copy, room } = stackedCopy(scene)

  return (scene.suppressArt ? '' : placeInRoom(art(room), room)) + copy
}

export const fullCopy = (scene: LayoutScene): string =>
  scene.canvas.copy({
    bottom: contentBottom(scene),
    sizes: fullSizes(scene),
    top: CONTENT_TOP,
    width: scene.width - MARGIN * 2 - 60,
    x: MARGIN
  })

/** Copy beside artwork on wide canvases, below it on square and portrait ones. */
export const splitLayout = (scene: LayoutScene, art: PlacedArt, column = COLUMN, sizes?: readonly number[]): string => {
  if (isStacked(scene)) return stackedLayout(scene, () => art)

  const extraHeight = scene.height - 630
  const bottom = contentBottom(scene)
  const x = round(art.x + scene.width - 1200)
  const y = round(art.y + extraHeight / 2)
  const visual = scene.suppressArt ? '' : `<g transform="translate(${x} ${y})">${art.svg}</g>`

  return (
    visual +
    scene.canvas.copy({
      bottom,
      top: CONTENT_TOP,
      width: column + scene.width - 1200,
      x: MARGIN,
      ...(sizes ? { sizes } : {})
    })
  )
}

export const centered = (art: PresetArt, x: number): PlacedArt => ({
  ...art,
  x,
  // Tall artwork stays clear of the header and may run off the bottom edge instead.
  y: round(Math.max(CONTENT_TOP, SLOT.y + (SLOT.height - art.height) / 2))
})

/** The shared visual slot. Its coordinates are public, because custom decorations align to them. */
export const imageArt = (scene: LayoutScene, image: string): PlacedArt => {
  const { background, fit, padding } = scene.presentation
  const size = { height: SLOT.height - padding * 2, width: SLOT.width - padding * 2 }
  const frame = `x="${SLOT.x}" y="${SLOT.y}" width="${SLOT.width}" height="${SLOT.height}" rx="40"`

  return {
    ...SLOT,
    svg:
      `<g transform="translate(${-SLOT.x} ${-SLOT.y})"><clipPath id="visual"><rect ${frame}/></clipPath>` +
      `<g clip-path="url(#visual)"><rect ${frame} fill="${escapeXml(background)}"/>` +
      `<image href="${escapeXml(image)}" x="${SLOT.x + padding}" y="${SLOT.y + padding}" width="${size.width}" height="${size.height}" preserveAspectRatio="xMidYMid ${fit === 'contain' ? 'meet' : 'slice'}"/></g>` +
      `<rect ${frame} fill="none" stroke="${escapeXml(scene.theme.foreground)}" stroke-opacity="0.16"/></g>`
  }
}

export interface FooterOptions {
  /** Width of the copy column, when artwork starts further left than usual. */
  column?: number
  /** The layout credits the author itself, so the footer leaves them out. */
  creditsAuthor?: boolean
  /** Show the domain here because the backdrop is too busy behind the header. */
  domain?: boolean
  /** Leave out the accent when there are no details. */
  quiet?: boolean
  /** No artwork reaches the bottom edge, so the footer can use the full width. */
  wide?: boolean
}

export const renderHeader = (scene: LayoutScene): string => {
  const { accent, brand, canvas, domain, logo, theme, width } = scene
  const name = { letterSpacing: -0.3, size: 27, weight: 650 }

  const mark = logo
    ? `<image href="${escapeXml(logo)}" x="${MARGIN}" y="62" width="42" height="42" preserveAspectRatio="xMidYMid meet"/>`
    : `<g transform="translate(${MARGIN} 62)">${avatarArt({ accent, canvas, theme }, { id: 'mark', image: undefined, name: Array.from(brand.name.trim())[0] ?? '', size: 42 })}</g>`

  return (
    mark +
    canvas.text(canvas.line(brand.name, { ...name, maximumWidth: domain ? width - 560 : width - 210 }), {
      ...name,
      x: 128,
      y: 92.5
    }) +
    (domain
      ? canvas.text(canvas.line(domain, { maximumWidth: 330, size: 22 }), {
          align: 'right',
          color: scene.onImage ? theme.foreground : theme.muted,
          size: 22,
          x: width - MARGIN,
          y: 91
        })
      : '')
  )
}

/** Author and details, or a short accent when the card has neither. */
export const renderFooter = (
  scene: LayoutScene,
  { column = COLUMN, creditsAuthor = false, domain = false, quiet = false, wide = false }: FooterOptions = {}
): string => {
  const { canvas, data, theme } = scene
  const author = creditsAuthor ? undefined : data.author
  const baseline = round(scene.height - 54)
  const details = footerDetails(data, creditsAuthor)

  if (domain && scene.domain) {
    const address = { maximumWidth: 330, size: 22 }

    return (
      canvas.text(canvas.line(scene.domain, address), {
        align: 'right',
        color: theme.muted,
        size: address.size,
        x: scene.width - MARGIN,
        y: baseline
      }) + renderFooter({ ...scene, width: scene.width - 360 }, { creditsAuthor, quiet, wide })
    )
  }

  // The credit already closes the card, so it needs no accent of its own.
  if (creditsAuthor && data.author && !details.length) return ''

  if (!author && !details.length) {
    if (quiet) return ''

    return `<rect x="${MARGIN}" y="${round(scene.height - 58)}" width="64" height="8" rx="4" fill="${escapeXml(scene.accent)}"/>`
  }

  // The artwork can reach the bottom edge, so the footer keeps to the copy column.
  const maximumWidth = wide || scene.height - 630 >= STACK_FROM ? scene.width - MARGIN * 2 : column
  let x = MARGIN
  let output = ''

  if (author) {
    const name = { size: 23, weight: 650 }
    const nameWidth = details.length ? maximumWidth * 0.5 : maximumWidth - 56
    const label = canvas.line(author.name, { ...name, maximumWidth: nameWidth })

    output +=
      `<g transform="translate(${x} ${baseline - 29})">${avatarArt(scene, { id: 'avatar', image: scene.avatar, name: author.name, size: 42 })}</g>` +
      canvas.text(label, { ...name, x: x + 56, y: baseline })

    x += 56 + canvas.measure(label, name) + 18
  }

  return (
    output +
    canvas.text(canvas.line(details.join('  ·  '), { maximumWidth: MARGIN + maximumWidth - x, size: 22 }), {
      color: theme.muted,
      size: 22,
      x,
      y: baseline
    })
  )
}
