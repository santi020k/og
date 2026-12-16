import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { codeLines, tokenizeLine } from '../src/preset-code.js'
import { readableOn, resolveTheme } from '../src/preset-themes.js'
import {
  createPresetRenderer,
  type PresetCardData,
  type PresetLayout,
  type PresetRendererOptions,
  presetThemes,
  presetVariants
} from '../src/presets.js'
import type { OgFormat } from '../src/types.js'
import { balanceMeasuredText, wrapMeasuredText } from '../src/typography.js'

const context = (format: OgFormat, width = 1200, height = 630) => ({
  format, height, outputPath: `/tmp/card.${format}`, root: '/tmp', width
})

const renderSvg = async (
  data: PresetCardData,
  options: PresetRendererOptions = {},
  size: readonly [number, number] = [1200, 630]
): Promise<string> => {
  const output = await createPresetRenderer(options)(data, context('svg', ...size))

  if (typeof output !== 'string') throw new Error('Expected SVG output.')

  return output
}

const copy = (svg: string): string[] => (
  [...svg.matchAll(/<text [^>]+>([^<]*)<\/text>/gu)].map(match => match[1] ?? '')
)

const complete: PresetCardData = {
  author: { name: 'Ada Example', role: 'Engineer' },
  code: { content: 'const answer = 42', filename: 'answer.js' },
  description: 'A description for every layout.',
  event: { day: '24', location: 'Madrid', month: 'Oct', time: '18:00' },
  meta: ['Oct 24', '5 min read'],
  stats: [{ label: 'Pages', value: '1,953' }, { label: 'Cached', value: '99%' }],
  title: 'One card, every layout'
}

const contrast = (first: string, second: string): number => {
  const luminance = (color: string) => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map(index => {
      const channel = Number.parseInt(color.slice(index, index + 2), 16) / 255

      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })

    return red * 0.2126 + green * 0.7152 + blue * 0.0722
  }

  const [light = 0, dark = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a)

  return (light + 0.05) / (dark + 0.05)
}

describe('preset layouts', () => {
  it.each(presetVariants)('renders %s at landscape, square, portrait, and banner sizes', async variant => {
    const renderer = createPresetRenderer({ brand: { domain: 'example.com', name: 'Example' } })

    for (const [width, height] of [[1200, 630], [540, 540], [540, 960], [750, 250]] as const) {
      const output = await renderer({ ...complete, variant }, context('png', width, height))
      const { data, info } = await sharp(output as Buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true })

      expect(info).toMatchObject({ height, width })

      // The background reaches the far corner, so no canvas shape leaves an unpainted edge.
      expect([...data.subarray(-3)].some(channel => channel > 0)).toBe(true)
    }
  })

  it.each(presetVariants)('keeps %s useful with only a title', async variant => {
    expect(copy(await renderSvg({ title: 'Hello', variant })).join(' ')).toContain('Hello')
  })

  it('scales uniformly and gives other aspect ratios more room', async () => {
    const square = await renderSvg({ title: 'Square', variant: 'product' }, {}, [1080, 1080])

    expect(square).toContain('<g transform="scale(0.9)">')

    expect(square).toContain('<rect width="1200" height="1200"')

    await expect(renderSvg({ title: 'Banner' }, {}, [1500, 500])).resolves.toContain('<rect width="1890" height="630"')
  })

  it('names the valid choices when a variant, layout, or theme is unknown', async () => {
    const data = { title: 'Hello', variant: 'poster' } as unknown as PresetCardData

    await expect(renderSvg(data)).rejects.toThrow(/Unknown preset variant "poster"\. Use article, code/u)

    await expect(renderSvg({ layout: 'pricing', title: 'Hello' })).rejects.toThrow('Unknown preset layout "pricing"')

    await expect(renderSvg({ theme: 'neon' as 'paper', title: 'Hello' })).rejects.toThrow('Unknown preset theme "neon"')
  })

  it('shows author and details once, whichever part of the layout owns them', async () => {
    const article = copy(await renderSvg({ ...complete, variant: 'article' }))

    expect(article).toContain('Ada Example')

    expect(article).toContain('Engineer · Oct 24 · 5 min read')

    const quote = copy(await renderSvg({ ...complete, variant: 'quote' }))

    expect(quote.filter(text => text === 'Ada Example')).toHaveLength(1)

    expect(quote).toContain('Engineer')

    expect(quote).toContain('Oct 24 · 5 min read')
  })

  it('translates, replaces, and hides badges', async () => {
    const labels = { docs: 'Référence' }

    expect(copy(await renderSvg({ title: 'Guide', variant: 'docs' }, { labels }))).toContain('RÉFÉRENCE')

    expect(copy(await renderSvg({ badge: 'API', title: 'Guide', variant: 'docs' }, { labels }))).toContain('API')

    expect(copy(await renderSvg({ badge: '', brand: { name: 'Example' }, title: 'Guide' }))).toEqual(['Guide', 'E', 'Example'])
  })

  it('shrinks figures to their column and shows at most four', async () => {
    const stats = Array.from({ length: 5 }, (_, index) => ({ label: `Label ${index}`, value: `${index},000,000` }))
    const text = copy(await renderSvg({ stats, title: 'Numbers', variant: 'stats' }))

    expect(text).toContain('3,000,000')

    expect(text).not.toContain('4,000,000')
  })

  it('draws code in a monospaced face that is embedded only when used', async () => {
    const code = await renderSvg({ ...complete, variant: 'code' })

    expect(code).toContain('font-family="JetBrains Mono Variable"')

    expect(code).toContain('@font-face{font-family:"JetBrains Mono Variable"')

    expect(copy(code)).toEqual(expect.arrayContaining(['const', 'answer', '42', 'answer.js']))

    await expect(renderSvg({ ...complete, variant: 'docs' })).resolves.not.toContain('JetBrains')
  })

  it('marks long snippets as shortened', async () => {
    const content = Array.from({ length: 40 }, (_, index) => `line${index}`).join('\n')
    const text = copy(await renderSvg({ code: content, title: 'Long', variant: 'code' }))

    expect(text).toContain('line0')

    expect(text).not.toContain('line39')

    expect(text).toContain('…')
  })

  it('selects background patterns per card, config, and variant', async () => {
    await expect(renderSvg({ title: 'Grid', variant: 'docs' })).resolves.toContain('id="texture" width="48"')

    await expect(renderSvg({ title: 'Dots', variant: 'docs' }, { pattern: 'dots' })).resolves.toContain('width="30"')

    await expect(renderSvg({ pattern: 'none', title: 'Plain', variant: 'docs' }, { pattern: 'dots' }))
      .resolves.not.toContain('id="texture"')
  })

  it('tracks local portraits and code fonts as renderer inputs', () => {
    const renderer = createPresetRenderer({ typography: { code: { file: 'fonts/code.woff2' } } })

    expect(renderer.sourceFiles?.({ author: { avatar: 'ada.png', name: 'Ada' }, title: 'Hello' }))
      .toEqual(['ada.png', 'fonts/code.woff2'])
  })
})

describe('project layouts', () => {
  it('receives measured drawing tools and the resolved theme', async () => {
    interface PricingCard extends PresetCardData {
      price: string
    }

    const renderer = createPresetRenderer<PricingCard>({
      brand: { name: 'Example' },
      layouts: {
        pricing: ({ accent, copy: drawCopy, data, height, readableOn: readable, text, width, wrap }) => {
          const lines = wrap('One short line that needs two', { maximumLines: 2, maximumWidth: 260, size: 30 })

          return drawCopy({ bottom: height - 100, top: 136, width: 600, x: 72 }) +
            text(data.price, { align: 'right', color: readable(accent), size: 120, weight: 800, x: width - 72, y: 300 }) +
            lines.map((line, index) => text(line, { size: 30, x: 800, y: 400 + index * 40 })).join('')
        }
      },
      theme: 'paper'
    })

    const data = { layout: 'pricing', price: '€29 <mo>', title: 'Simple pricing' }
    const output = await renderer(data, context('svg'))

    expect(output).toContain('>€29 &lt;mo&gt;</text>')

    expect(output).toContain(`fill="${presetThemes.paper.background}" font-family`)

    expect(copy(String(output))).toEqual(expect.arrayContaining(['Example', 'Simple pricing']))

    expect(Buffer.isBuffer(await renderer(data, context('png')))).toBe(true)
  })

  it('can own the complete canvas', async () => {
    const layouts = {
      poster: { footer: false, header: false, render: () => Promise.resolve('<rect id="poster"/>') }
    }

    const output = await renderSvg({ layout: 'poster', title: 'Poster' }, { brand: { name: 'Example' }, layouts })

    expect(output).toContain('<rect id="poster"/>')

    expect(copy(output)).toEqual([])
  })
})

describe('preset themes', () => {
  it.each(Object.entries(presetThemes))('keeps %s copy readable', (_name, theme) => {
    for (const color of [theme.foreground, theme.muted]) {
      for (const surface of [theme.background, theme.panel]) {
        expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5)
      }
    }

    expect(contrast(theme.accent, readableOn(theme.accent, theme))).toBeGreaterThanOrEqual(4.5)
  })

  it('layers card colors over the configured palette', () => {
    expect(resolveTheme('paper', { accent: '#ff0000' })).toEqual({ ...presetThemes.paper, accent: '#ff0000' })

    expect(resolveTheme({ accent: '#ff0000' }, 'ocean')).toEqual(presetThemes.ocean)

    expect(readableOn('purple', presetThemes.paper)).toBe(presetThemes.paper.background)
  })
})

describe('copy measurement', () => {
  const font = { measure: (value: string, size: number) => value.length * size }

  it('balances lines without adding one or changing the words', () => {
    const parameters = { font, fontSize: 1, maximumLines: 3, maximumWidth: 24, value: 'Write it once and ship it anywhere' }

    expect(wrapMeasuredText(parameters)).toEqual(['Write it once and ship', 'it anywhere'])

    expect(balanceMeasuredText(parameters)).toEqual(['Write it once and', 'ship it anywhere'])
  })

  it('does not mistake folded whitespace for truncated copy', () => {
    expect(wrapMeasuredText({ font, fontSize: 1, maximumLines: 1, maximumWidth: 40, value: 'Folded\n  YAML   title' }))
      .toEqual(['Folded YAML title'])
  })
})

describe('code snippets', () => {
  it('removes shared indentation and outer blank lines', () => {
    expect(codeLines('\n    if (ready) {\n\tgo()\r\n    }\n\n')).toEqual(['  if (ready) {', 'go()', '  }'])
  })

  it('classifies tokens without treating URLs or private fields as comments', () => {
    const kinds = (line: string) => tokenizeLine(line).map(({ kind, value }) => [value, kind])

    expect(kinds('const url = \'https://example.com\' // home')).toEqual([
      ['const', 'keyword'],
      ['url', 'plain'],
      ['=', 'punctuation'],
      ['\'https://example.com\'', 'string'],
      ['// home', 'comment']
    ])

    expect(kinds('this.#count')).toEqual([['this', 'keyword'], ['.#', 'punctuation'], ['count', 'plain']])

    expect(kinds('# install')).toEqual([['# install', 'comment']])
  })
})

describe('tight copy', () => {
  it('marks copy as shortened when a long word was split before the lost text', () => {
    const font = { measure: (value: string) => value.length }
    const lines = wrapMeasuredText({ font, fontSize: 1, maximumLines: 4, maximumWidth: 2, value: 'aaaaaaaa  aa' })

    expect(lines).toEqual(['aa', 'aa', 'aa', 'a…'])
  })

  it('shrinks a range of days instead of cutting it', async () => {
    const event = { day: '24–26', month: 'Oct' }

    expect(copy(await renderSvg({ event, title: 'Summit', variant: 'event' }))).toContain('24–26')
  })

  it('gives up supporting copy before overflowing its region', async () => {
    const title = 'A long title '.repeat(20)

    const layout = (bottom: number): PresetLayout => ({
      footer: false,
      header: false,
      render: ({ copy: draw }) => draw({ bottom, top: 136, width: 1056, x: 72 })
    })

    const svg = await renderSvg({ description: 'gyp', layout: 'tight', title }, {
      layouts: {
        tight: layout(360)
      }
    })

    expect(copy(svg)).toContain('gyp')

    const tight = await renderSvg({ description: 'gyp', layout: 'tight', title }, {
      layouts: {
        tight: layout(240)
      }
    })

    const baselines = [...tight.matchAll(/<text x="[^"]+" y="([^"]+)"/gu)].map(match => Number(match[1]))

    expect(copy(tight)).not.toContain('gyp')

    expect(Math.max(...baselines)).toBeLessThan(240)
  })

  it('loads the uppercase initial of the configured brand', async () => {
    const draw = async (data: PresetCardData, brand: string) => {
      const output = await createPresetRenderer({ brand: { name: brand } })(data, context('png'))

      return sharp(output as Buffer).extract({ height: 90, left: 60, top: 40, width: 70 }).raw().toBuffer()
    }

    const configured = await draw({ title: 'Hello' }, 'при')
    const perCard = await draw({ brand: { name: 'при' }, title: 'Hello' }, 'Other')

    expect(configured.equals(perCard)).toBe(true)
  })
})
