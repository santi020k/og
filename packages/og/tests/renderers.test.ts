import sharp from 'sharp'
import { describe, expect, it as test } from 'vitest'

import { createSatoriRenderer, html } from '../src/renderers/satori.js'
import { createSharpRenderer } from '../src/renderers/sharp.js'
import type { OgRenderContext } from '../src/types.js'

const context = (format: OgRenderContext['format']): OgRenderContext => ({
  format,
  height: 315,
  outputPath: `/tmp/card.${format}`,
  root: '/tmp',
  width: 600
})

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 315"><rect width="600" height="315" fill="#6d28d9"/></svg>'

// Big-endian 16-bit words. Negative values become their two's complement.
const words = (...values: number[]): Buffer => {
  const data = Buffer.alloc(values.length * 2)

  for (const [index, value] of values.entries()) data.writeUInt16BE(value & 0xffff, index * 2)

  return data
}

// OpenType table tags.
// cspell:words cmap glyf hhea hmtx loca maxp

/** A TrueType font that draws "I" as a solid box. No machine has it installed. */
const boxFont = (): Buffer => {
  const tables: Record<string, Buffer> = {
    // Format 12 maps U+0049 to glyph 1.
    cmap: words(0, 1, 3, 10, 0, 12, 12, 0, 0, 28, 0, 0, 0, 1, 0, 0x49, 0, 0x49, 0, 1),
    // One on-curve contour: (100, 0), (900, 0), (900, 800), (100, 800).
    glyf: words(1, 100, 0, 900, 800, 3, 0, 0x0101, 0x0101, 100, 800, 0, -800, 0, 0, 800, 0),
    // Version, revision, checksum, magic number, flags, units per em, dates, bounds, style and short offsets.
    head: words(1, 0, 1, 0, 0, 0, 0x5f0f, 0x3cf5, 0, 1000, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 900, 800, 0, 0, 2, 0, 0),
    hhea: words(1, 0, 800, -200, 0, 1000, 0, 0, 900, 1, 0, 0, 0, 0, 0, 0, 0, 2),
    hmtx: words(1000, 0, 1000, 100),
    // Glyph 0 is empty. Short offsets count 16-bit words.
    loca: words(0, 0, 17),
    maxp: words(0, 0x5000, 2)
  }

  const tags = Object.keys(tables).sort()
  const records: Buffer[] = []
  const bodies: Buffer[] = []
  let offset = 12 + tags.length * 16

  for (const tag of tags) {
    const body = tables[tag] ?? Buffer.alloc(0)
    const record = Buffer.alloc(16)

    record.write(tag, 'latin1')

    record.writeUInt32BE(offset, 8)

    record.writeUInt32BE(body.length, 12)

    records.push(record)

    bodies.push(body, Buffer.alloc(-body.length & 3))

    offset += body.length + (-body.length & 3)
  }

  return Buffer.concat([words(1, 0, tags.length, 0, 0, 0), ...records, ...bodies])
}

describe('createSharpRenderer', () => {
  test('preserves SVG output', async () => {
    const renderer = createSharpRenderer({ renderSvg: () => svg })

    await expect(renderer({}, context('svg'))).resolves.toBe(svg)
  })

  test.each(['png', 'webp', 'jpg', 'avif'] as const)('encodes %s at the requested dimensions', async format => {
    const renderer = createSharpRenderer({ renderSvg: () => svg })
    const output = await renderer({}, context(format))
    const metadata = await sharp(output).metadata()

    const expectedFormat =
      new Map([
        ['avif', 'heif'],
        ['jpg', 'jpeg']
      ]).get(format) ?? format

    expect(metadata.width).toBe(600)

    expect(metadata.height).toBe(315)

    expect(metadata.format).toBe(expectedFormat)
  })
})

describe('html', () => {
  const markup = (source: string) => `
    <style>.title { color: red }</style>
    <div class="flex p-4" style="display:flex;font-size:32px">
      <img src="${source}" width="10" /><p class="title">Café &amp; 日本 🚀 ... done</p>
    </div>
  `

  test('parses a string like the same tagged template', () => {
    const fromString = html(markup('cover.png'))

    const fromTemplate = html`
    <style>.title { color: red }</style>
    <div class="flex p-4" style="display:flex;font-size:32px">
      <img src="${'cover.png'}" width="10" /><p class="title">Café &amp; 日本 🚀 ... done</p>
    </div>
  `

    expect(fromString).toEqual(fromTemplate)
  })

  test('parses a string with a large embedded image without copying it per character', () => {
    const source = `data:image/png;base64,${'iVBORw0KGgo/+'.repeat(80_000)}`
    // Copying this string per character takes minutes.
    const node = html(markup(source))

    expect(JSON.stringify(node)).toContain(source)
  }, 5000)
})

describe('createSatoriRenderer', () => {
  const renderer = createSatoriRenderer({
    satori: { fonts: [] },
    template: () => html`
      <div style="display:flex;width:100%;height:100%;background:#111827"></div>
    `
  })

  test('preserves generated SVG', async () => {
    const output = await renderer({}, context('svg'))

    expect(output.toString()).toContain('<svg')
  })

  test('preserves the exact pixels of a font-independent template', async () => {
    const output = await renderer({}, context('png'))
    const center = { height: 1, left: 300, top: 150, width: 1 }
    const pixel = await sharp(output).extract(center).ensureAlpha().raw().toBuffer()

    expect([...pixel]).toEqual([17, 24, 39, 255])
  })

  test.each(['png', 'webp', 'jpeg', 'avif'] as const)('rasterizes and encodes %s output', async format => {
    const output = await renderer({}, context(format))
    const metadata = await sharp(output).metadata()

    expect(metadata.mediaType).toBe(`image/${format}`)

    expect(metadata.width).toBe(600)

    expect(metadata.height).toBe(315)
  })

  test('applies Sharp PNG options', async () => {
    const encoded = createSatoriRenderer({
      satori: { fonts: [] },
      sharp: { png: { palette: true } },
      template: () => html`<div style="display:flex;width:100%;height:100%;background:#111827"></div>`
    })

    expect((await sharp(await renderer({}, context('png'))).metadata()).isPalette).toBe(false)

    expect((await sharp(await encoded({}, context('png'))).metadata()).isPalette).toBe(true)
  })

  describe('with embedFont: false', () => {
    const text = (embedFont: boolean) =>
      createSatoriRenderer({
        satori: { embedFont, fonts: [{ data: boxFont(), name: 'Box', weight: 400 }] },
        template: () => html`
        <div style="display:flex;width:100%;height:100%;background:#fff;color:#000;font-family:Box;font-size:100px">
          IIII
        </div>
      `
      })

    test('keeps live text in SVG output', async () => {
      expect(String(await text(false)({}, context('svg')))).toMatch(/<text[^>]+font-family="box"/u)
    })

    test.each(['png', 'webp', 'jpeg', 'avif'] as const)('draws %s text with the configured fonts', async format => {
      const pixels = async (embedFont: boolean) =>
        sharp(await text(embedFont)({}, context(format)))
          .raw()
          .toBuffer()
      const outlined = await pixels(true)

      expect(outlined.some(value => value < 64)).toBe(true)

      expect((await pixels(false)).equals(outlined)).toBe(true)
    })
  })
})
