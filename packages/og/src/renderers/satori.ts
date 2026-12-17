import { fileURLToPath } from 'node:url'

import { Resvg } from '@resvg/resvg-js'
import satori, { type SatoriOptions } from 'satori'
import { html as createHtml } from 'satori-html'
import sharp from 'sharp'

import type { WorkerRendererOptions } from '../config.js'
import type { OgRenderContext, OgRenderer, OgWorkerRenderer } from '../types.js'

import type { SharpRendererOptions } from './sharp.js'

type SatoriNode = Parameters<typeof satori>[0]

const isHtmlNode = (value: unknown): value is SatoriNode => (
  typeof value === 'object' && value !== null && 'type' in value && 'props' in value
)

// satori-html copies a plain string one character at a time, which takes seconds with embedded images.
const asTemplate = (value: string): TemplateStringsArray => Object.assign([value], { raw: [value] })

/** Typed wrapper around satori-html whose upstream VNode type is structurally accepted by Satori. */
export const html = (
  templates: string | TemplateStringsArray,
  ...expressions: unknown[]
): SatoriNode => {
  const template = typeof templates === 'string' && !expressions.length ? asTemplate(templates) : templates
  const node: unknown = createHtml(template, ...expressions)

  if (!isHtmlNode(node)) throw new TypeError('satori-html returned an invalid node.')

  return node
}

export interface SatoriRendererOptions<T> {
  /**
   * Satori font definitions and other renderer options. Width and height come from each card.
   * `embedFont: false` keeps live text in SVG output only. Raster formats always draw glyph outlines
   * from these fonts, so their pixels never depend on the fonts installed on the machine.
   */
  satori: Omit<SatoriOptions, 'height' | 'width'>
  sharp?: Omit<SharpRendererOptions<never>, 'renderSvg'>
  template: (data: T, context: OgRenderContext) => Promise<SatoriNode> | SatoriNode
}

export const createSatoriRenderer = <T>(options: SatoriRendererOptions<T>): OgRenderer<T> => (
  async (data, context) => {
    const svg = await satori(await options.template(data, context), {
      ...options.satori,
      // Resvg cannot read Satori's font bytes and would draw live text with a host font instead.
      ...(context.format === 'svg' ? {} : { embedFont: true }),
      height: context.height,
      width: context.width
    })

    if (context.format === 'svg') return svg

    // Satori outlines glyphs here. Only a nested SVG with live text can need host fonts.
    const loadSystemFonts = svg.includes('<text') || svg.includes('image/svg+xml')
    const png = new Resvg(svg, { font: { loadSystemFonts } }).render().asPng()

    if (context.format === 'png' && !options.sharp?.png) return png

    const image = sharp(png)

    if (context.format === 'jpeg' || context.format === 'jpg') {
      return image.jpeg(options.sharp?.jpeg).toBuffer()
    }

    switch (context.format) {
      case 'avif':
        return image.avif(options.sharp?.avif).toBuffer()

      case 'png':
        return image.png(options.sharp?.png).toBuffer()

      case 'webp':
        return image.webp(options.sharp?.webp).toBuffer()
    }
  }
)

/** Create workers directly from a module exporting SatoriRendererOptions. */
export const createSatoriWorkerRenderer = <T = unknown>(
  options: WorkerRendererOptions
): OgWorkerRenderer<T> => ({
  exportName: options.exportName ?? 'default',
  factoryModule: fileURLToPath(new URL('./satori-worker-factory.js', import.meta.url)),
  kind: 'worker',
  module: options.module instanceof URL ? fileURLToPath(options.module) : options.module
})

export type { SatoriOptions }
