import { readFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'
import { defineConfig } from './config.js'
import { fileExists } from './files.js'
import { createCanvas, escapeXml, round } from './preset-canvas.js'
import { type DroppedItems, type FooterOptions, type LayoutScene, renderFooter, renderHeader } from './preset-frame.js'
import { builtInLayouts, renderPattern } from './preset-layouts.js'
import { markPresetRenderer } from './preset-marker.js'
import { readableOn, resolveTheme } from './preset-themes.js'
import type {
  PresetBrand,
  PresetCardData,
  PresetConfig,
  PresetImage,
  PresetImageFit,
  PresetLayout,
  PresetLayoutDefinition,
  PresetRendererOptions,
  PresetVariant,
  PresetWarning
} from './preset-types.js'
import { materializeRemoteImage } from './remote-image.js'
import { createSharpRenderer } from './renderers/sharp.js'
import type { OgConfig, OgRenderContext, OgRenderer } from './types.js'
import { createFontLoader, type FontFileCache, type PresetFontOptions } from './typography.js'
import { PRESET_VERSION } from './version.js'

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
}

const SVG_EMBEDDABLE_RASTER_TYPES = new Set(['image/jpeg', 'image/png'])

const remoteUrl = /^https?:\/\//iu

const effectiveBrand = (brand: PresetBrand | undefined, data: PresetCardData): PresetBrand => ({
  name: 'Open Graph',
  ...brand,
  ...data.brand
})

const resolveImage = async (
  image: PresetImage | undefined,
  context: OgRenderContext,
  remoteImages: PresetRendererOptions['remoteImages'],
  normalizeRaster = false
): Promise<string | undefined> => {
  if (!image) return undefined

  let source: string

  if (typeof image === 'string') {
    source = image
  } else {
    if (!remoteImages) {
      throw new Error('Remote preset image descriptors require preset.remoteImages to be configured.')
    }

    source = await materializeRemoteImage(image, context.root, remoteImages)
  }

  if (source.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,(.+)$/u.exec(source)

    if (!normalizeRaster || !match || SVG_EMBEDDABLE_RASTER_TYPES.has(match[1] ?? '')) return source

    if (match[1] === 'image/svg+xml') return source

    const normalized = await sharp(Buffer.from(match[2] ?? '', 'base64'))
      .png({ adaptiveFiltering: true, compressionLevel: 9 })
      .toBuffer()

    return `data:image/png;base64,${normalized.toString('base64')}`
  }

  if (remoteUrl.test(source)) {
    throw new Error('Remote preset image URLs must use a pinned { url, sha256, type } descriptor.')
  }

  const filePath = path.isAbsolute(source) ? source : path.resolve(context.root, source)

  if (!(await fileExists(filePath))) return source

  const mime = MIME_TYPES[path.extname(filePath).toLowerCase()]

  if (!mime) throw new Error(`Unsupported preset image format: ${source}`)

  const bytes = await readFile(filePath)

  if (!normalizeRaster || mime === 'image/svg+xml' || SVG_EMBEDDABLE_RASTER_TYPES.has(mime)) {
    return `data:${mime};base64,${bytes.toString('base64')}`
  }

  const normalized = await sharp(bytes).png({ adaptiveFiltering: true, compressionLevel: 9 }).toBuffer()

  return `data:image/png;base64,${normalized.toString('base64')}`
}

/** Every string a layout might draw, so fallback glyphs load before anything is measured. */
const collectCopy = (value: unknown, output: string[] = []): string[] => {
  if (typeof value === 'string') {
    if (!value.startsWith('data:')) output.push(value, value.toUpperCase())
  } else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) collectCopy(item, output)
  }

  return output
}

const isVariant = (value: string): value is PresetVariant => Object.hasOwn(builtInLayouts, value)

const resolveVariant = (value: string): PresetVariant => {
  if (isVariant(value)) return value

  throw new Error(
    `Unknown preset variant "${value}". Use ${Object.keys(builtInLayouts).join(', ')}, or name a project layout with layout.`
  )
}

const resolveLayout = <T extends PresetCardData>(
  name: string | undefined,
  layouts: PresetRendererOptions<T>['layouts']
): PresetLayoutDefinition<T> | undefined => {
  if (name === undefined) return undefined

  const layout: PresetLayout<T> | undefined = layouts && Object.hasOwn(layouts, name) ? layouts[name] : undefined

  if (!layout) throw new Error(`Unknown preset layout "${name}". Add it to preset.layouts.`)

  return typeof layout === 'function' ? { render: layout } : layout
}

interface PresetFonts {
  code: ReturnType<typeof createFontLoader>
  text: ReturnType<typeof createFontLoader>
}

const MAXIMUM_LISTED_GRAPHEMES = 20

const codePoints = (grapheme: string): string =>
  Array.from(
    grapheme,
    character => `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`
  ).join(' ')

const cardName = (context: OgRenderContext): string => {
  const relative = path.relative(context.root, context.outputPath)

  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : context.outputPath
}

const missingGlyphsWarning = (context: OgRenderContext, characters: readonly string[]): PresetWarning => {
  const listed = characters.slice(0, MAXIMUM_LISTED_GRAPHEMES).map(grapheme => `${grapheme} (${codePoints(grapheme)})`)
  const more = characters.length - listed.length
  const one = characters.length === 1

  return {
    characters,
    message:
      `${cardName(context)}: no preset font has a glyph for ${listed.join(', ')}${more ? ` and ${more} more` : ''}, ` +
      `so ${one ? 'it renders as an empty box' : 'they render as empty boxes'}. ` +
      `Add a font that covers ${one ? 'it' : 'them'} to preset.typography.fallbacks.`,
    outputPath: context.outputPath,
    type: 'missing-glyphs'
  }
}

const droppedItemsWarning = (context: OgRenderContext, dropped: DroppedItems): PresetWarning => ({
  ...dropped,
  message:
    `${cardName(context)}: the ${dropped.layout} layout shows up to ${dropped.limit} items from ${dropped.field}, ` +
    `so ${dropped.dropped} more ${dropped.dropped === 1 ? 'was' : 'were'} left out.`,
  outputPath: context.outputPath,
  type: 'dropped-items'
})

/** Surface warnings where Node.js shows them by default. process.on('warning') can collect them too. */
const emitPresetWarning = (warning: PresetWarning): void => {
  process.emitWarning(warning.message, {
    code: warning.type === 'missing-glyphs' ? 'OG_PRESET_MISSING_GLYPHS' : 'OG_PRESET_DROPPED_ITEMS',
    type: 'PresetWarning'
  })
}

const resolvePresentation = (data: PresetCardData, options: PresetRendererOptions<never>, panel: string) => {
  const presentation = {
    background: panel,
    fit: 'cover' as PresetImageFit,
    padding: 0,
    ...options.imagePresentation,
    ...data.imagePresentation
  }

  if (!Number.isFinite(presentation.padding) || presentation.padding < 0 || presentation.padding >= 175) {
    throw new Error('Preset image presentation padding must be between 0 and 174 pixels.')
  }

  return presentation
}

const renderPresetSvg = async <T extends PresetCardData>(
  data: T,
  context: OgRenderContext,
  options: PresetRendererOptions<T>,
  fonts: PresetFonts
): Promise<string> => {
  const variant = resolveVariant(data.variant ?? options.variant ?? 'simple')
  const builtIn = builtInLayouts[variant]
  const custom = resolveLayout(data.layout, options.layouts)
  const theme = resolveTheme(options.theme, data.theme)
  const accent = data.accent ?? theme.accent
  const brand = effectiveBrand(options.brand, data)
  const domain = data.domain ?? brand.domain
  const embed = (source: PresetImage | undefined) => resolveImage(source, context, options.remoteImages, true)
  const image = await embed(data.image)
  const logo = await embed(brand.logo)
  const avatar = await embed(data.author?.avatar)
  const label = options.labels?.[variant] ?? builtIn.label
  const badge = (data.badge ?? data.eyebrow ?? (custom ? '' : label)).toUpperCase()
  const glyphs = collectCopy([data, brand.name, domain, badge]).join(' ')

  const [font, code] = await Promise.all([fonts.text(context.root, glyphs), fonts.code(context.root, glyphs)])

  // Lay out at a fixed scale along the tighter dimension. The other one gains space instead of stretching.
  const scale = Math.min(context.width / 1200, context.height / 630)
  const width = round(context.width / scale)
  const height = round(context.height / scale)
  const missing = new Set<string>()
  const warn = options.onWarning ?? emitPresetWarning

  const paint: LayoutScene['paint'] = colors =>
    createCanvas({
      ...colors,
      code,
      copy: { badge, description: data.description, title: data.title },
      font,
      format: context.format,
      missing
    })

  const canvas = paint({ accent, theme })
  const decoration = custom ? undefined : await options.decoration?.(data, context, { accent, theme })
  const pattern = data.pattern ?? options.pattern ?? custom?.pattern ?? (custom ? 'none' : builtIn.pattern)

  const scene: LayoutScene = {
    accent,
    avatar,
    brand,
    canvas,
    data,
    domain,
    height,
    image,
    logo,
    onImage:
      pattern === 'beams' || (!custom && (variant === 'cover' || (variant === 'screenshot' && image !== undefined))),
    paint,
    presentation: resolvePresentation(data, options, theme.panel),
    suppressArt: decoration !== undefined,
    theme,
    warn: dropped => {
      warn(droppedItemsWarning(context, dropped))
    },
    width
  }

  const customFooter: FooterOptions | false = custom?.footer === false ? false : { wide: true }
  const footer = custom ? customFooter : (builtIn.footer ?? {})
  const header = (custom ?? builtIn).header !== false

  const content = custom
    ? await custom.render({
        accent,
        copy: canvas.copy,
        data,
        escape: escapeXml,
        format: context.format,
        height,
        image,
        readableOn: surface => readableOn(surface, theme),
        text: canvas.text,
        theme,
        width,
        wrap: canvas.wrap
      })
    : builtIn.render(scene)

  const body = [
    custom ? '' : (builtIn.backdrop?.(scene) ?? ''),
    // Rings sit where artwork goes, so they only accompany copy on its own.
    pattern === 'rings' && !custom && image ? '' : renderPattern(scene, pattern, !custom && variant === 'poster'),
    content,
    header ? renderHeader(footer !== false && footer.domain ? { ...scene, domain: undefined } : scene) : '',
    footer ? renderFooter(scene, footer) : ''
  ].join('')

  if (missing.size) warn(missingGlyphsWarning(context, [...missing]))

  const background = escapeXml(theme.background)
  const color = escapeXml(accent)

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${context.width} ${context.height}" role="img" aria-label="${escapeXml(data.title)}">
  <defs>
    ${context.format === 'svg' ? `<style>${canvas.css()}</style>` : ''}
    <radialGradient id="glow" cx="92%" cy="12%" r="78%">
      <stop stop-color="${color}" stop-opacity="0.24"/>
      <stop offset="0.5" stop-color="${color}" stop-opacity="0.07"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0"/>
    </radialGradient>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="18"/></filter>
  </defs>
  <g transform="scale(${scale})">
    <rect width="${width}" height="${height}" fill="${background}"/>
    <rect width="${width}" height="${height}" fill="url(#glow)"/>
    ${body}
  </g>
  ${decoration ?? ''}
</svg>`
    .replaceAll(/[ \t]+$/gmu, '')
    .trim()
}

const isLocalFile = (source: PresetImage | undefined): source is string =>
  typeof source === 'string' && source.length > 0 && !source.startsWith('data:') && !remoteUrl.test(source)

/**
 * Options that change the artwork. Local files are tracked by content, and their paths can differ between
 * checkouts. The remote image cache and its limits never reach the output.
 */
const fingerprintOptions = <T extends PresetCardData>(options: PresetRendererOptions<T>): unknown => {
  const { brand, onWarning: _onWarning, remoteImages, typography, ...visual } = options
  // Fallback files are tracked by content too. Their count and order still change which font draws a character.
  const fallbacks = (fonts: PresetFontOptions['fallbacks']) => fonts?.map(() => 'file')

  return {
    ...visual,
    brand: { ...brand, logo: isLocalFile(brand?.logo) ? undefined : brand?.logo },
    typography: {
      ...typography,
      code: { ...typography?.code, fallbacks: fallbacks(typography?.code?.fallbacks), file: undefined },
      fallbacks: fallbacks(typography?.fallbacks),
      file: undefined
    }
  }
}

export const createPresetRenderer = <T extends PresetCardData = PresetCardData>(
  options: PresetRendererOptions<T> = {}
): OgRenderer<T> => {
  const files: FontFileCache = new Map()

  const fonts: PresetFonts = {
    code: createFontLoader(options.typography?.code, 'code', options.typography?.fallbacks, files),
    text: createFontLoader(options.typography, 'text', [], files)
  }

  const renderer = createSharpRenderer<T>({
    ...options.sharp,
    renderSvg: (data, context) => renderPresetSvg(data, context, options, fonts),
    webp: options.sharp?.webp ?? { effort: 4, quality: 86 }
  })

  renderer.sourceFiles = data =>
    [
      effectiveBrand(options.brand, data).logo,
      data.image,
      data.author?.avatar,
      options.typography?.file,
      options.typography?.code?.file,
      ...(options.typography?.fallbacks ?? []).map(font => font.file),
      ...(options.typography?.code?.fallbacks ?? []).map(font => font.file)
    ].filter(isLocalFile)

  return markPresetRenderer(renderer, fingerprintOptions(options))
}

export const definePresetConfig = <T extends PresetCardData = PresetCardData>(config: PresetConfig<T>): OgConfig<T> => {
  const { preset, ...shared } = config
  const configuredCache = shared.cache
  const configuredLogo = preset?.brand?.logo
  const remoteLogoDigest = typeof configuredLogo === 'object' ? configuredLogo.sha256.toLowerCase() : undefined

  const cache =
    configuredCache === false
      ? false
      : {
          ...(typeof configuredCache === 'object' ? configuredCache : {}),
          key: [
            `preset-v${PRESET_VERSION}`,
            remoteLogoDigest ? `remote-logo-${remoteLogoDigest}` : undefined,
            typeof configuredCache === 'object' ? configuredCache.key : undefined
          ]
            .filter(Boolean)
            .join(':')
        }

  return defineConfig({ ...shared, cache, renderer: createPresetRenderer<T>(preset) })
}

export {
  type PresetTheme,
  type PresetThemeInput,
  type PresetThemeName,
  presetThemes
} from './preset-themes.js'
export {
  type PresetAuthor,
  type PresetBar,
  type PresetBrand,
  type PresetCardData,
  type PresetChange,
  type PresetCode,
  type PresetComparison,
  type PresetComparisonSide,
  type PresetConfig,
  type PresetCopyOptions,
  type PresetDecorationContext,
  type PresetDroppedItemsWarning,
  type PresetEvent,
  type PresetImage,
  type PresetImageFit,
  type PresetImagePresentation,
  type PresetLayout,
  type PresetLayoutContext,
  type PresetLayoutDefinition,
  type PresetLayoutRenderer,
  type PresetMissingGlyphsWarning,
  type PresetPattern,
  type PresetRelease,
  type PresetRendererOptions,
  type PresetStat,
  type PresetTextOptions,
  type PresetVariant,
  type PresetWarning,
  type PresetWrapOptions,
  presetVariants
} from './preset-types.js'
export type {
  PresetRemoteImage,
  PresetRemoteImageOptions,
  PresetRemoteImageType
} from './remote-image.js'
export { materializeRemoteImage } from './remote-image.js'
export type { PresetFallbackFont, PresetFontOptions, PresetTypographyOptions } from './typography.js'
