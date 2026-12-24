import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { type FontLoader, type Node, type PrepareOptions, Renderer, type RendererOptions } from '@takumi-rs/core'
import { fromJsx } from '@takumi-rs/helpers/jsx'
import sharp from 'sharp'

import { resolveInside } from '../paths.js'
import type { Awaitable, OgRenderContext, OgRenderer } from '../types.js'

import type { SharpRendererOptions } from './sharp.js'

/** HTML, a Takumi node, or an element from React, Preact, satori-html or another JSX runtime. */
export type TakumiTemplate = Node | Parameters<typeof fromJsx>[0]

/** Font bytes, or a description with bytes. Takumi also accepts URLs, but those need a download. */
export type TakumiFont = Exclude<FontLoader, string>

export interface TakumiRendererOptions<T> {
  /** Every font a card can use. Takumi never reads fonts installed on the machine. */
  fonts: readonly TakumiFont[]
  /**
   * PNG, JPEG, WebP, GIF or SVG bytes by the `src` a template uses. Other sources are read as files
   * inside the project root, so `/logo.png` and `logo.png` name the same file.
   */
  images?: Readonly<Record<string, Uint8Array>>
  /** Draw a fallback glyph instead of failing when no font covers a character. */
  allowMissingGlyphs?: boolean
  renderer?: RendererOptions
  sharp?: Omit<SharpRendererOptions<never>, 'renderSvg'>
  takumi?: Pick<PrepareOptions, 'colorScheme' | 'css' | 'lang'>
  /** Return HTML, a Takumi node or a JSX-shaped element. */
  template: (data: T, context: OgRenderContext) => Awaitable<TakumiTemplate>
}

const isNode = (value: TakumiTemplate): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value && !('props' in value)

const readSource = async (
  source: string,
  root: string,
  images: TakumiRendererOptions<never>['images']
): Promise<Uint8Array> => {
  const supplied = images && Object.hasOwn(images, source) ? images[source] : undefined

  if (supplied) return supplied

  if (/^[a-z][a-z\d+.-]*:|^\/\//iu.test(source)) {
    throw new Error(`Takumi templates cannot download files. Supply image bytes with images: ${source}`)
  }

  // A root-relative src, as HTML templates write it, names a file from the project root.
  const file = resolveInside(root, source.startsWith('/') ? `.${source}` : source, 'Takumi template image')
  const bytes = await readFile(file)

  // Takumi has no AVIF decoder. PNG keeps the pixels Sharp decoded.
  return path.extname(file).toLowerCase() === '.avif' ? sharp(bytes).png().toBuffer() : bytes
}

/** Experimental. Needs the optional `@takumi-rs/core` and `@takumi-rs/helpers` peer dependencies. */
export const createTakumiRenderer = <T>(options: TakumiRendererOptions<T>): OgRenderer<T> => {
  let ready: Promise<Renderer> | undefined

  const load = async (): Promise<Renderer> => {
    const renderer = new Renderer(options.renderer)

    // Registration order is the fallback order, so keep it sequential.
    for (const font of options.fonts) {
      if (typeof font === 'string') throw new TypeError(`Takumi fonts must be bytes, not a URL: ${String(font)}`)

      await renderer.registerFont(font)
    }

    return renderer
  }

  return async (data, context) => {
    ready ??= load()

    const renderer = await ready
    const template = await options.template(data, context)
    const css = [...(options.takumi?.css ?? [])]
    let source: Node | string

    if (typeof template === 'string' || isNode(template)) source = template
    else {
      const converted = await fromJsx(template)

      source = converted.node

      css.push(...converted.css)
    }

    const prepared = await renderer.prepare(source, {
      ...options.takumi,
      css,
      height: context.height,
      images: {
        fetch: async url => new Response(new Uint8Array(await readSource(url, context.root, options.images)))
      },
      ...(options.allowMissingGlyphs
        ? {}
        : {
            loadFallbacks: fallbacks => {
              const missing = fallbacks.map(fallback => fallback.grapheme).join(' ')

              throw new Error(`No Takumi font draws: ${missing}. Add a font that covers it.`)
            }
          }),
      width: context.width
    })

    if (context.format === 'svg') return renderer.renderSvg(prepared)

    if (context.format === 'png' && !options.sharp?.png) return renderer.render(prepared, { format: 'png' })

    const pixels = await renderer.render(prepared, { format: 'raw' })
    const image = sharp(pixels, { raw: { channels: 4, height: context.height, width: context.width } })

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
}

export type { Node as TakumiNode }
