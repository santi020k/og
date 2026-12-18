import type { PresetTheme, PresetThemeInput } from './preset-themes.js'
import type { PresetRemoteImage, PresetRemoteImageOptions } from './remote-image.js'
import type { SharpRendererOptions } from './renderers/sharp.js'
import type { Awaitable, OgConfig, OgRenderContext } from './types.js'
import type { PresetTypographyOptions } from './typography.js'

export const presetVariants = [
  'article',
  'bento',
  'chart',
  'code',
  'compare',
  'cover',
  'docs',
  'event',
  'poster',
  'product',
  'profile',
  'quote',
  'release',
  'screenshot',
  'simple',
  'stats'
] as const

export type PresetVariant = (typeof presetVariants)[number]
export type PresetPattern = 'beams' | 'dots' | 'grid' | 'none' | 'rings'

export type PresetImage = PresetRemoteImage | string
export type PresetImageFit = 'contain' | 'cover'

export interface PresetBrand {
  domain?: string
  logo?: PresetImage
  name: string
}

export interface PresetImagePresentation {
  /** Surface behind the image. Defaults to the preset panel color. */
  background?: string
  /** Preserve the complete image or fill and crop the visual slot. Defaults to cover. */
  fit?: PresetImageFit
  /** Inset from every edge of the visual slot in output pixels. Defaults to 0. */
  padding?: number
}

export interface PresetAuthor {
  avatar?: PresetImage
  name: string
  role?: string
}

export interface PresetCode {
  content: string
  /** Title of the code window. */
  filename?: string
}

export interface PresetEvent {
  /** Preformatted day, such as "24". Dates are never parsed, so output stays locale-independent. */
  day: string
  location?: string
  /** Preformatted month, such as "OCT". */
  month: string
  time?: string
}

export interface PresetStat {
  label: string
  value: string
}

export interface PresetBar {
  /** Length of the bar relative to the others. Must be zero or more. */
  amount: number
  /** Draw this bar in the accent color. Defaults to the last bar when none is highlighted. */
  highlight?: boolean
  label: string
  /** Preformatted figure beside the bar, such as "479 ms". Defaults to the amount. */
  value?: string
}

export interface PresetComparisonSide {
  label: string
  /** Short context under the figure. */
  note?: string
  value: string
}

export interface PresetComparison {
  after: PresetComparisonSide
  before: PresetComparisonSide
}

export interface PresetChange {
  /** Short category, such as "Added" or "Fixed". */
  kind?: string
  text: string
}

export interface PresetRelease {
  /** Up to four changes, one line each. */
  changes?: readonly PresetChange[]
  version: string
}

export interface PresetCardData {
  accent?: string
  /** Address shown in the screenshot preset's window. Defaults to the domain. An empty string hides it. */
  address?: string
  /** Person shown in the footer, or credited by the quote preset. */
  author?: PresetAuthor
  /** Category above the title. An empty string hides it. */
  badge?: string
  brand?: Partial<PresetBrand>
  /** Up to five bars shown by the chart preset. */
  chart?: readonly PresetBar[]
  /** Source shown by the code preset. */
  code?: PresetCode | string
  /** Two figures shown side by side by the compare preset. */
  compare?: PresetComparison
  description?: string
  domain?: string
  /** Date shown by the event preset. */
  event?: PresetEvent
  eyebrow?: string
  image?: PresetImage
  imagePresentation?: PresetImagePresentation
  /** Name of a project layout from preset.layouts. Takes precedence over variant. */
  layout?: string
  /** Short footer details, such as a date and reading time. */
  meta?: readonly string[]
  pattern?: PresetPattern
  /** Version and changes shown by the release preset. */
  release?: PresetRelease
  /** Up to four figures shown by the stats and bento presets. */
  stats?: readonly PresetStat[]
  /** Named palette, or colors layered over the configured theme. */
  theme?: PresetThemeInput
  title: string
  variant?: PresetVariant
}

export interface PresetDecorationContext {
  accent: string
  theme: Readonly<PresetTheme>
}

export interface PresetTextOptions {
  align?: 'center' | 'left' | 'right'
  /** Defaults to the theme foreground. */
  color?: string
  /** Use the monospaced typeface. */
  code?: boolean
  letterSpacing?: number
  opacity?: number
  size: number
  /** Defaults to 500. */
  weight?: number
  x: number
  /** Text baseline. */
  y: number
}

export interface PresetWrapOptions {
  /** Even out line lengths without adding lines. */
  balance?: boolean
  code?: boolean
  letterSpacing?: number
  /** Defaults to 1. Longer copy ends in an ellipsis. */
  maximumLines?: number
  maximumWidth: number
  size: number
  weight?: number
}

export interface PresetCopyOptions {
  /** Lowest edge the copy may reach. */
  bottom: number
  /** Position within the available height. Defaults to center. */
  position?: 'bottom' | 'center' | 'top'
  maximumDescriptionLines?: number
  maximumTitleLines?: number
  /** Candidate title sizes, largest first. The first one that fits is used. */
  sizes?: readonly number[]
  top: number
  width: number
  x: number
}

export interface PresetLayoutContext<T extends PresetCardData = PresetCardData> {
  accent: string
  /** Draw the standard badge, title, and description inside a region. */
  copy: (options: PresetCopyOptions) => string
  data: Readonly<T>
  /** Escape a value for an SVG attribute or text node. */
  escape: (value: string) => string
  format: OgRenderContext['format']
  /** Canvas height in layout units. 630 at the default aspect ratio. */
  height: number
  /** Embedded card image, ready for an SVG image href. */
  image: string | undefined
  /** Pick the theme color that stays readable on a surface. */
  readableOn: (surface: string) => string
  /** Draw measured text. Raster output receives outlines, SVG output keeps selectable text. */
  text: (value: string, options: PresetTextOptions) => string
  theme: Readonly<PresetTheme>
  /** Canvas width in layout units. 1200 at the default aspect ratio. */
  width: number
  /** Split copy into measured lines. */
  wrap: (value: string, options: PresetWrapOptions) => string[]
}

/** Return a trusted SVG fragment drawn in layout units. */
export type PresetLayoutRenderer<T extends PresetCardData = PresetCardData> = (
  context: PresetLayoutContext<T>
) => Awaitable<string>

export interface PresetLayoutDefinition<T extends PresetCardData = PresetCardData> {
  /** Draw the author and meta footer. Defaults to true. */
  footer?: boolean
  /** Draw the brand header. Defaults to true. */
  header?: boolean
  /** Background pattern when neither the card nor the config selects one. */
  pattern?: PresetPattern
  render: PresetLayoutRenderer<T>
}

export type PresetLayout<T extends PresetCardData = PresetCardData> =
  | PresetLayoutDefinition<T>
  | PresetLayoutRenderer<T>

interface PresetWarningBase {
  /** Readable summary that names the card. */
  message: string
  /** Output file of the card, as the renderer received it. */
  outputPath: string
}

/** Copy that renders as empty boxes, because no configured font has an outline for it. */
export interface PresetMissingGlyphsWarning extends PresetWarningBase {
  /** Each grapheme once, in the order the card draws them. */
  characters: readonly string[]
  type: 'missing-glyphs'
}

/** Items beyond what a built-in layout can show. */
export interface PresetDroppedItemsWarning extends PresetWarningBase {
  /** Number of items left out. */
  dropped: number
  /** Card data field, such as "stats" or "release.changes". */
  field: string
  layout: PresetVariant
  /** Most items the layout draws from the field. */
  limit: number
  type: 'dropped-items'
}

export type PresetWarning = PresetDroppedItemsWarning | PresetMissingGlyphsWarning

export interface PresetRendererOptions<T extends PresetCardData = PresetCardData> {
  brand?: PresetBrand
  /** Trusted SVG fragment rendered in the visual slot instead of the built-in decoration. */
  decoration?: (
    data: Readonly<T>,
    context: Readonly<OgRenderContext>,
    decoration: Readonly<PresetDecorationContext>
  ) => Awaitable<string | undefined>
  /** Opt into content-addressed downloads for remote image descriptors. */
  remoteImages?: false | PresetRemoteImageOptions
  /** Default presentation for card images. Individual cards can override each field. */
  imagePresentation?: PresetImagePresentation
  /** Default badge for each variant. Use it to translate or rename the built-in labels. */
  labels?: Partial<Record<PresetVariant, string>>
  /** Project-owned layouts, selected by a card's layout field. */
  layouts?: Readonly<Record<string, PresetLayout<T>>>
  /**
   * Receives problems that still produce a card, such as missing glyphs or items a layout leaves out.
   * Defaults to a Node.js process warning. Warnings never change the output or its cache key.
   */
  onWarning?: (warning: PresetWarning) => void
  /** Background pattern for every card. Each variant has its own default. */
  pattern?: PresetPattern
  sharp?: Omit<SharpRendererOptions<never>, 'renderSvg'>
  /** Named palette or individual colors. */
  theme?: PresetThemeInput
  typography?: PresetTypographyOptions
  variant?: PresetVariant
}

export interface PresetConfig<T extends PresetCardData = PresetCardData> extends Omit<OgConfig<T>, 'renderer'> {
  preset?: PresetRendererOptions<T>
}
