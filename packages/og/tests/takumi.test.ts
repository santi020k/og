import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it as test, vi } from 'vitest'

import { generate } from '../src/generate.js'
import { html } from '../src/renderers/satori.js'
import { createTakumiRenderer, type TakumiRendererOptions, type TakumiTemplate } from '../src/renderers/takumi.js'
import type { OgRenderContext } from '../src/types.js'

const inter = await readFile(
  createRequire(import.meta.url).resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
)

const fonts = [{ data: inter, name: 'Inter' }]
const fill = 'width:100%;height:100%'
let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'santi-og-takumi-'))
})

afterEach(async () => {
  vi.unstubAllGlobals()

  await rm(root, { force: true, recursive: true })
})

const context = (format: OgRenderContext['format'] = 'png'): OgRenderContext => ({
  format,
  height: 100,
  outputPath: path.join(root, `card.${format}`),
  root,
  width: 200
})

const render = async (
  template: TakumiTemplate,
  format?: OgRenderContext['format'],
  options: Partial<TakumiRendererOptions<object>> = {}
) => createTakumiRenderer<object>({ fonts, template: () => template, ...options })({}, context(format))

const centerOf = async (output: Awaited<ReturnType<typeof render>>): Promise<number[]> => [
  ...(await sharp(output).ensureAlpha().extract({ height: 1, left: 100, top: 50, width: 1 }).raw().toBuffer())
]

const solid = (background: string) => sharp({ create: { background, channels: 3, height: 10, width: 10 } })
const image = (source: string) => `<img src="${source}" style="${fill}">`

describe('createTakumiRenderer', () => {
  test.each(['png', 'webp', 'jpeg', 'avif'] as const)('encodes %s output', async format => {
    const metadata = await sharp(await render(`<div style="${fill};background:#123">Hi</div>`, format)).metadata()

    expect(metadata).toMatchObject({ height: 100, mediaType: `image/${format}`, width: 200 })
  })

  test('returns SVG output as text', async () => {
    expect(await render('<div>Hi</div>', 'svg')).toMatch(/^<svg/u)
  })

  test.each([
    ['HTML', `<div style="${fill};background:#0f0"></div>`],
    ['HTML with a style element', `<style>.a{${fill};background:#0f0}</style><div class="a"></div>`],
    ['a Takumi node', { style: { background: '#0f0', height: '100%', width: '100%' }, type: 'container' }],
    ['a satori-html element', html`<div style="display:flex;width:100%;height:100%;background:#0f0"></div>`]
  ] satisfies [string, TakumiTemplate][])('accepts %s', async (_, template) => {
    expect(await centerOf(await render(template))).toEqual([0, 255, 0, 255])
  })

  test('keeps transparency with and without Sharp options', async () => {
    const template = `<div style="${fill};background:rgba(255,0,0,.5)"></div>`

    expect(await centerOf(await render(template))).toEqual([255, 0, 0, 128])

    expect(await centerOf(await render(template, 'png', { sharp: { png: {} } }))).toEqual([255, 0, 0, 128])
  })

  test.each(['png', 'jpeg', 'webp', 'avif'] as const)('draws a %s file from the project', async format => {
    await writeFile(path.join(root, `cover.${format}`), await solid('#fff').toFormat(format).toBuffer())

    expect(await centerOf(await render(image(`cover.${format}`)))).toEqual([255, 255, 255, 255])
  })

  test('reads a root-relative src from the project root', async () => {
    await mkdir(path.join(root, 'images'))

    await writeFile(path.join(root, 'images/cover.png'), await solid('#0f0').png().toBuffer())

    expect(await centerOf(await render(image('/images/cover.png')))).toEqual([0, 255, 0, 255])
  })

  test('draws the new bytes when one renderer sees a changed file', async () => {
    const renderer = createTakumiRenderer<object>({ fonts, template: () => image('cover.png') })

    await writeFile(path.join(root, 'cover.png'), await solid('#f00').png().toBuffer())

    expect(await centerOf(await renderer({}, context()))).toEqual([255, 0, 0, 255])

    await writeFile(path.join(root, 'cover.png'), await solid('#00f').png().toBuffer())

    expect(await centerOf(await renderer({}, context()))).toEqual([0, 0, 255, 255])
  })

  test('never downloads images but accepts supplied bytes', async () => {
    const request = vi.fn()
    const source = 'https://images.example/cover.png'

    vi.stubGlobal('fetch', request)

    for (const remote of [source, '//images.example/cover.png']) {
      await expect(render(image(remote))).rejects.toThrow('cannot download files')
    }

    const images = { [source]: await solid('#f00').png().toBuffer() }

    expect(await centerOf(await render(image(source), 'png', { images }))).toEqual([255, 0, 0, 255])

    expect(request).not.toHaveBeenCalled()
  })

  test('rejects font URLs from untyped configs without a download', async () => {
    const request = vi.fn()
    const urls: unknown = ['https://fonts.example/font.woff2']

    vi.stubGlobal('fetch', request)

    await expect(render('<div>Hi</div>', 'png', { fonts: urls as typeof fonts })).rejects.toThrow('must be bytes')

    expect(request).not.toHaveBeenCalled()
  })

  test('rejects missing images and paths outside the project', async () => {
    await mkdir(path.join(root, 'project'))

    await writeFile(path.join(root, 'secret.png'), await solid('#f00').png().toBuffer())

    const renderer = createTakumiRenderer<{ src: string }>({ fonts, template: ({ src }) => image(src) })
    const project = { ...context(), root: path.join(root, 'project') }

    await expect(renderer({ src: '../secret.png' }, project)).rejects.toThrow('must stay inside')

    // A path that starts with / is read from the project root, so a file system path cannot leave it either.
    await expect(renderer({ src: path.join(root, 'secret.png') }, project)).rejects.toThrow('ENOENT')

    await expect(renderer({ src: 'missing.png' }, project)).rejects.toThrow('ENOENT')
  })

  test('names characters no font draws unless missing glyphs are allowed', async () => {
    await expect(render('<div>Hi 日</div>')).rejects.toThrow('No Takumi font draws: 日')

    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await expect(render('<div>Hi 日</div>', 'png', { allowMissingGlyphs: true })).resolves.toBeInstanceOf(Buffer)
  })

  test('generates identical files at any concurrency', async () => {
    const cards = Array.from({ length: 6 }, (_, index) => ({
      data: { title: `Card ${index}` },
      output: `${index}.webp`
    }))

    const run = async (concurrency: number) => {
      await generate({
        cache: false,
        cards,
        concurrency,
        renderer: createTakumiRenderer<{ title: string }>({
          fonts,
          template: ({ title }) => ({ style: { fontSize: 72 }, text: title, type: 'text' })
        }),
        root
      })

      return Promise.all(cards.map(card => readFile(path.join(root, 'public/og', card.output))))
    }

    expect(await run(4)).toEqual(await run(1))
  })
})
