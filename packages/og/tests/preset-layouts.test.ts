import sharp from 'sharp'
import { describe, expect, it as test } from 'vitest'

import { codeLines, tokenizeLine } from '../src/preset-code.js'
import { readableOn, resolveTheme, shiftHue } from '../src/preset-themes.js'
import {
  createPresetRenderer,
  type PresetCardData,
  type PresetLayout,
  type PresetRendererOptions,
  type PresetWarning,
  presetThemes,
  presetVariants
} from '../src/presets.js'
import type { OgFormat } from '../src/types.js'
import { balanceMeasuredText, wrapMeasuredText } from '../src/typography.js'

const context = (format: OgFormat, width = 1200, height = 630) => ({
  format,
  height,
  outputPath: `/tmp/card.${format}`,
  root: '/tmp',
  width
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

const copy = (svg: string): string[] => [...svg.matchAll(/<text [^>]+>([^<]*)<\/text>/gu)].map(match => match[1] ?? '')

const renderWarnings = async (
  data: PresetCardData,
  size: readonly [number, number] = [1200, 630]
): Promise<{ text: string[]; warnings: PresetWarning[] }> => {
  const warnings: PresetWarning[] = []
  const svg = await renderSvg(data, { onWarning: warning => warnings.push(warning) }, size)

  return { text: copy(svg), warnings }
}

/** Placement of the first scaled artwork group, in layout units. */
const placement = (svg: string) => {
  const [, x = '', y = '', scale = ''] =
    /<g transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)">/u.exec(svg) ?? []

  return { scale: Number(scale), x: Number(x), y: Number(y) }
}

const titleSize = (svg: string): number => Number(/font-size="(\d+)" font-weight="750"/u.exec(svg)?.[1])

const complete: PresetCardData = {
  author: { name: 'Ada Example', role: 'Engineer' },
  chart: [
    { amount: 48, label: 'Before', value: '48 s' },
    { amount: 12, label: 'After', value: '12 s' }
  ],
  code: { content: 'const answer = 42', filename: 'answer.js' },
  compare: { after: { label: 'Now', note: 'Same pages', value: '12 s' }, before: { label: 'Then', value: '48 s' } },
  description: 'A description for every layout.',
  event: { day: '24', location: 'Madrid', month: 'Oct', time: '18:00' },
  meta: ['Oct 24', '5 min read'],
  release: { changes: [{ kind: 'Added', text: 'Six presets' }], version: '2.0' },
  stats: [
    { label: 'Pages', value: '1,953' },
    { label: 'Cached', value: '99%' }
  ],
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
  test.each(presetVariants)('renders %s at landscape, square, portrait, and banner sizes', async variant => {
    const renderer = createPresetRenderer({ brand: { domain: 'example.com', name: 'Example' } })

    for (const [width, height] of [
      [1200, 630],
      [540, 540],
      [540, 960],
      [750, 250]
    ] as const) {
      const output = await renderer({ ...complete, variant }, context('png', width, height))
      const { data, info } = await sharp(output as Buffer)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })

      expect(info).toMatchObject({ height, width })

      // The background reaches the far corner, so no canvas shape leaves an unpainted edge.
      expect([...data.subarray(-3)].some(channel => channel > 0)).toBe(true)
    }
  })

  test.each(presetVariants)('keeps %s useful with only a title', async variant => {
    expect(copy(await renderSvg({ title: 'Hello', variant })).join(' ')).toContain('Hello')
  })

  test('scales uniformly and gives other aspect ratios more room', async () => {
    const square = await renderSvg({ title: 'Square', variant: 'product' }, {}, [1080, 1080])

    expect(square).toContain('<g transform="scale(0.9)">')

    expect(square).toContain('<rect width="1200" height="1200"')

    await expect(renderSvg({ title: 'Banner' }, {}, [1500, 500])).resolves.toContain('<rect width="1890" height="630"')
  })

  test('centers stacked artwork, including the ring around a profile', async () => {
    for (const [variant, artWidth, bleed] of [
      ['profile', 350, 38],
      ['product', 390, 0],
      ['docs', 500, 0]
    ] as const) {
      for (const size of [
        [1080, 1080],
        [1080, 1920]
      ] as const) {
        const { scale, x } = placement(await renderSvg({ ...complete, variant }, {}, size))

        // Layout units are 1200 wide at both sizes.
        expect(x + (artWidth * scale) / 2).toBeCloseTo(600, 0)

        expect(x - bleed * scale).toBeGreaterThanOrEqual(72)

        expect(x + (artWidth + bleed) * scale).toBeLessThanOrEqual(1128.01)
      }
    }

    // Landscape artwork keeps its slot beside the copy.
    expect(await renderSvg({ title: 'Ada', variant: 'profile' })).toContain('<g transform="translate(778 156)">')
  })

  test('fills a story with larger copy instead of a gap above it', async () => {
    const card = {
      badge: 'New',
      description: 'A short description.',
      title: 'Ship the card',
      variant: 'product'
    } as const
    const square = await renderSvg(card, {}, [1080, 1080])
    const story = await renderSvg(card, {}, [1080, 1920])

    expect(titleSize(story)).toBeGreaterThan(titleSize(square))

    const { scale, y } = placement(story)
    const badge = Number(/<rect x="72" y="([\d.]+)"/u.exec(story)?.[1])
    const below = badge - (y + 392 * scale)

    // The artwork sits in the middle of the room the copy leaves, not at the top of a fixed region.
    expect(below - 56).toBeCloseTo(y - 136, 0)

    expect(below).toBeLessThan(400)
  })

  test('names the valid choices when a variant, layout, or theme is unknown', async () => {
    const data = { title: 'Hello', variant: 'billboard' } as unknown as PresetCardData

    await expect(renderSvg(data)).rejects.toThrow(/Unknown preset variant "billboard"\. Use article, bento/u)

    await expect(renderSvg({ layout: 'pricing', title: 'Hello' })).rejects.toThrow('Unknown preset layout "pricing"')

    await expect(renderSvg({ theme: 'neon' as 'paper', title: 'Hello' })).rejects.toThrow('Unknown preset theme "neon"')
  })

  test('shows author and details once, whichever part of the layout owns them', async () => {
    const article = copy(await renderSvg({ ...complete, variant: 'article' }))

    expect(article).toContain('Ada Example')

    expect(article).toContain('Engineer · Oct 24 · 5 min read')

    const quote = copy(await renderSvg({ ...complete, variant: 'quote' }))

    expect(quote.filter(text => text === 'Ada Example')).toHaveLength(1)

    expect(quote).toContain('Engineer')

    expect(quote).toContain('Oct 24 · 5 min read')
  })

  test('translates, replaces, and hides badges', async () => {
    const labels = { docs: 'Référence' }

    expect(copy(await renderSvg({ title: 'Guide', variant: 'docs' }, { labels }))).toContain('RÉFÉRENCE')

    expect(copy(await renderSvg({ badge: 'API', title: 'Guide', variant: 'docs' }, { labels }))).toContain('API')

    expect(copy(await renderSvg({ badge: '', brand: { name: 'Example' }, title: 'Guide' }))).toEqual([
      'Guide',
      'E',
      'Example'
    ])
  })

  test('shrinks figures to their column and shows at most four', async () => {
    const stats = Array.from({ length: 5 }, (_, index) => ({ label: `Label ${index}`, value: `${index},000,000` }))
    const { text, warnings } = await renderWarnings({ stats, title: 'Numbers', variant: 'stats' })

    expect(text).toContain('3,000,000')

    expect(text).not.toContain('4,000,000')

    expect(warnings).toEqual([
      {
        dropped: 1,
        field: 'stats',
        layout: 'stats',
        limit: 4,
        message: 'card.svg: the stats layout shows up to 4 items from stats, so 1 more was left out.',
        outputPath: '/tmp/card.svg',
        type: 'dropped-items'
      }
    ])

    expect((await renderWarnings({ stats: stats.slice(0, 4), title: 'Numbers', variant: 'stats' })).warnings).toEqual(
      []
    )
  })

  test('shrinks long figures below the usual sizes before cutting them', async () => {
    const stats = ['1,234,567,890', '98,765,432,100', '12,345,678,901', '4,321,098,765'].map(value => ({
      label: 'Total',
      value
    }))

    expect(copy(await renderSvg({ stats, title: 'Numbers', variant: 'stats' }))).toEqual(
      expect.arrayContaining(stats.map(stat => stat.value))
    )

    // Beside a description, the figure tiles of a landscape bento are at their narrowest.
    const bento = ['16', '$12,345,678.90', '98,765,432,100', '7'].map(value => ({ label: 'Total', value }))

    for (const size of [
      [1200, 630],
      [1080, 1080],
      [1080, 1920]
    ] as const) {
      expect(
        copy(await renderSvg({ description: 'Details', stats: bento, title: 'Bento', variant: 'bento' }, {}, size))
      ).toEqual(expect.arrayContaining(['$12,345,678.90', '98,765,432,100']))
    }

    const compare = {
      after: { label: 'After', value: '12,345,678,901 requests a day' },
      before: { label: 'Before', value: '1,234 requests a day' }
    }

    expect(copy(await renderSvg({ compare, title: 'Faster', variant: 'compare' }))).toEqual(
      expect.arrayContaining(['12,345,678,901 requests a day', '1,234 requests a day'])
    )

    // A size floor keeps figures readable, so endless values are still shortened.
    expect(
      copy(
        await renderSvg({ stats: [{ label: 'Digits', value: '9'.repeat(200) }], title: 'Numbers', variant: 'stats' })
      ).join(' ')
    ).toContain('…')
  })

  test('draws code in a monospaced face that is embedded only when used', async () => {
    const code = await renderSvg({ ...complete, variant: 'code' })

    expect(code).toContain('font-family="JetBrains Mono Variable"')

    expect(code).toContain('@font-face{font-family:"JetBrains Mono Variable"')

    expect(copy(code)).toEqual(expect.arrayContaining(['const', 'answer', '42', 'answer.js']))

    await expect(renderSvg({ ...complete, variant: 'docs' })).resolves.not.toContain('JetBrains')
  })

  test('marks long snippets as shortened', async () => {
    const content = Array.from({ length: 40 }, (_, index) => `line${index}`).join('\n')
    const text = copy(await renderSvg({ code: content, title: 'Long', variant: 'code' }))

    expect(text).toContain('line0')

    expect(text).not.toContain('line39')

    expect(text).toContain('…')
  })

  test('selects background patterns per card, config, and variant', async () => {
    await expect(renderSvg({ title: 'Grid', variant: 'docs' })).resolves.toContain('id="texture" width="48"')

    await expect(renderSvg({ title: 'Dots', variant: 'docs' }, { pattern: 'dots' })).resolves.toContain('width="30"')

    await expect(
      renderSvg({ pattern: 'none', title: 'Plain', variant: 'docs' }, { pattern: 'dots' })
    ).resolves.not.toContain('id="texture"')
  })

  test('tracks local portraits and code fonts as renderer inputs', () => {
    const renderer = createPresetRenderer({ typography: { code: { file: 'fonts/code.woff2' } } })

    expect(renderer.sourceFiles?.({ author: { avatar: 'ada.png', name: 'Ada' }, title: 'Hello' })).toEqual([
      'ada.png',
      'fonts/code.woff2'
    ])
  })
})

describe('feature layouts', () => {
  const pixel =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

  test('lists up to four changes beside the version', async () => {
    const changes = Array.from({ length: 6 }, (_, index) => ({ kind: 'Added', text: `Change ${index}` }))
    const { text, warnings } = await renderWarnings({
      release: { changes, version: '2.0' },
      title: 'Release',
      variant: 'release'
    })

    expect(text).toEqual(expect.arrayContaining(['2.0', 'Added', 'Change 3']))

    expect(text).not.toContain('Change 4')

    expect(warnings).toMatchObject([
      {
        dropped: 2,
        field: 'release.changes',
        layout: 'release',
        limit: 4,
        message: 'card.svg: the release layout shows up to 4 items from release.changes, so 2 more were left out.'
      }
    ])
  })

  test('shrinks a long version to its column', async () => {
    for (const version of ['12.4.1-beta.3', 'v10.0.0-beta.12', '2026.12.16-nightly']) {
      for (const size of [
        [1200, 630],
        [1080, 1080],
        [1080, 1920]
      ] as const) {
        expect(
          copy(await renderSvg({ release: { version }, title: 'Release', variant: 'release' }, {}, size))
        ).toContain(version)
      }
    }
  })

  test('frames a screenshot with an address that can be changed or hidden', async () => {
    const brand = { domain: 'example.com', name: 'Example' }
    const card = { image: pixel, title: 'Website', variant: 'screenshot' } as const
    const occurrences = (text: string[]) => text.filter(value => value === 'example.com').length

    expect(occurrences(copy(await renderSvg(card, { brand })))).toBe(2)

    expect(copy(await renderSvg({ ...card, address: 'example.com/docs' }, { brand }))).toContain('example.com/docs')

    expect(occurrences(copy(await renderSvg({ ...card, address: '' }, { brand })))).toBe(1)
  })

  test('keeps the blurred screenshot backdrop bright to the edge', async () => {
    const white = await sharp({ create: { background: '#ffffff', channels: 3, height: 63, width: 120 } })
      .png()
      .toBuffer()
    const image = `data:image/png;base64,${white.toString('base64')}`
    const output = await createPresetRenderer()({ image, title: 'Edge', variant: 'screenshot' }, context('png'))
    const { data, info } = await sharp(output as Buffer)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const red = (x: number, y: number) => data[(y * info.width + x) * info.channels] ?? 0

    expect(Math.abs(red(1199, 20) - red(1100, 20))).toBeLessThan(12)
  })

  test('draws both compared figures at one size', async () => {
    const compare = { after: { label: 'After', value: '9 ms' }, before: { label: 'Before', value: '1,377 ms' } }
    const svg = await renderSvg({ compare, title: 'Faster', variant: 'compare' })
    const size = (value: string) => new RegExp(`font-size="([^"]+)"[^>]*>${value}<`, 'u').exec(svg)?.[1]

    expect(size('9 ms')).toBeDefined()

    expect(size('9 ms')).toBe(size('1,377 ms'))
  })

  test('scales bars from zero and highlights the last one unless told otherwise', async () => {
    const chart = [
      { amount: 50, label: 'A' },
      { amount: 100, label: 'B' },
      { amount: 0, label: 'C' }
    ]
    const pattern = /width="([\d.]+)" height="76" rx="[\d.]+" [^>]*opacity="([\d.]+)"/gu

    const bars = (svg: string) => [...svg.matchAll(pattern)].map(match => [Number(match[1]), Number(match[2])] as const)

    const [first, second, third] = bars(await renderSvg({ chart, title: 'Chart', variant: 'chart' }))

    expect(first?.[0]).toBeCloseTo((second?.[0] ?? 0) / 2, 1)

    expect(third).toEqual([0, 1])

    const highlighted = chart.map(item => ({ ...item, highlight: item.label === 'A' }))

    expect(
      bars(await renderSvg({ chart: highlighted, title: 'Chart', variant: 'chart' })).map(([, opacity]) => opacity)
    ).toEqual([1, 0.32, 0.32])
  })

  test('warns when a chart has more bars than it can draw', async () => {
    const chart = Array.from({ length: 6 }, (_, index) => ({ amount: index, label: `Bar ${index}` }))
    const { text, warnings } = await renderWarnings({ chart, title: 'Chart', variant: 'chart' })

    expect(text).toContain('Bar 4')

    expect(text).not.toContain('Bar 5')

    expect(warnings).toMatchObject([{ dropped: 1, field: 'chart', layout: 'chart', limit: 5, type: 'dropped-items' }])
  })

  test.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('rejects a chart amount of %s', async amount => {
    await expect(renderSvg({ chart: [{ amount, label: 'A' }], title: 'Chart', variant: 'chart' })).rejects.toThrow(
      'Preset chart amounts must be zero or more.'
    )
  })

  test('arranges bento tiles for whichever data the card has', async () => {
    const stats = Array.from({ length: 5 }, (_, index) => ({ label: `Label ${index}`, value: `${index}0` }))

    for (const size of [
      [1200, 630],
      [1080, 1080]
    ] as const) {
      const { text, warnings } = await renderWarnings(
        { description: 'Details', stats, title: 'Bento', variant: 'bento' },
        size
      )

      expect(text).toEqual(expect.arrayContaining(['Bento', 'Details', '00', '10', '20', '30']))

      expect(text).not.toContain('40')

      expect(warnings).toMatchObject([{ dropped: 1, field: 'stats', layout: 'bento', limit: 4 }])
    }

    expect(
      copy(await renderSvg({ ...complete, variant: 'bento' })).filter(text => text === 'Ada Example')
    ).toHaveLength(1)
  })

  test('moves the domain away from the beams on a poster', async () => {
    const brand = { domain: 'example.com', name: 'Example' }
    const domain = (svg: string) => Number(/y="([^"]+)"[^>]*>example\.com</u.exec(svg)?.[1])

    expect(domain(await renderSvg({ title: 'Poster', variant: 'poster' }, { brand }))).toBeGreaterThan(500)

    expect(domain(await renderSvg({ pattern: 'beams', title: 'Simple' }, { brand }))).toBeLessThan(120)
  })

  test('shows a badge on figure layouts only when a card sets one', async () => {
    for (const variant of ['bento', 'chart', 'compare', 'poster'] as const) {
      const plain = copy(await renderSvg({ title: 'Hello', variant }))

      expect(copy(await renderSvg({ badge: 'New', title: 'Hello', variant }))).toEqual(
        expect.arrayContaining([...plain, 'NEW'])
      )

      expect(plain).not.toContain('NEW')
    }
  })
})

describe('project layouts', () => {
  test('receives measured drawing tools and the resolved theme', async () => {
    interface PricingCard extends PresetCardData {
      price: string
    }

    const renderer = createPresetRenderer<PricingCard>({
      brand: { name: 'Example' },
      layouts: {
        pricing: ({ accent, copy: drawCopy, data: card, height, readableOn: readable, text, width, wrap }) => {
          const lines = wrap('One short line that needs two', { maximumLines: 2, maximumWidth: 260, size: 30 })

          return (
            drawCopy({ bottom: height - 100, top: 136, width: 600, x: 72 }) +
            text(card.price, {
              align: 'right',
              color: readable(accent),
              size: 120,
              weight: 800,
              x: width - 72,
              y: 300
            }) +
            lines.map((line, index) => text(line, { size: 30, x: 800, y: 400 + index * 40 })).join('')
          )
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

  test('can own the complete canvas', async () => {
    const layouts = {
      poster: { footer: false, header: false, render: () => Promise.resolve('<rect id="poster"/>') }
    }

    const output = await renderSvg({ layout: 'poster', title: 'Poster' }, { brand: { name: 'Example' }, layouts })

    expect(output).toContain('<rect id="poster"/>')

    expect(copy(output)).toEqual([])
  })
})

describe('preset themes', () => {
  test.each(Object.entries(presetThemes))('keeps %s copy readable', (_name, theme) => {
    for (const color of [theme.foreground, theme.muted]) {
      for (const surface of [theme.background, theme.panel]) {
        expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5)
      }
    }

    expect(contrast(theme.accent, readableOn(theme.accent, theme))).toBeGreaterThanOrEqual(4.5)
  })

  test('layers card colors over the configured palette', () => {
    expect(resolveTheme('paper', { accent: '#ff0000' })).toEqual({ ...presetThemes.paper, accent: '#ff0000' })

    expect(resolveTheme({ accent: '#ff0000' }, 'ocean')).toEqual(presetThemes.ocean)

    expect(readableOn('purple', presetThemes.paper)).toBe(presetThemes.paper.background)
  })
})

describe('hue shifts', () => {
  test('turns hex colors and leaves grays and other formats alone', () => {
    expect(shiftHue('#ff0000', 120)).toBe('#00ff00')

    expect(shiftHue('#f00', -120)).toBe('#0000ff')

    expect(shiftHue('#6d28d9', 360)).toBe('#6d28d9')

    expect(shiftHue('#fafafa', 60)).toBe('#fafafa')

    expect(shiftHue('purple', 60)).toBe('purple')
  })
})

describe('copy measurement', () => {
  const font = { measure: (value: string, size: number) => value.length * size }

  test('balances lines without adding one or changing the words', () => {
    const parameters = {
      font,
      fontSize: 1,
      maximumLines: 3,
      maximumWidth: 24,
      value: 'Write it once and ship it anywhere'
    }

    expect(wrapMeasuredText(parameters)).toEqual(['Write it once and ship', 'it anywhere'])

    expect(balanceMeasuredText(parameters)).toEqual(['Write it once and', 'ship it anywhere'])
  })

  test('does not mistake folded whitespace for truncated copy', () => {
    expect(
      wrapMeasuredText({ font, fontSize: 1, maximumLines: 1, maximumWidth: 40, value: 'Folded\n  YAML   title' })
    ).toEqual(['Folded YAML title'])
  })
})

describe('code snippets', () => {
  test('removes shared indentation and outer blank lines', () => {
    expect(codeLines('\n    if (ready) {\n\tgo()\r\n    }\n\n')).toEqual(['  if (ready) {', 'go()', '  }'])
  })

  test('classifies tokens without treating URLs or private fields as comments', () => {
    const kinds = (line: string) => tokenizeLine(line).map(({ kind, value }) => [value, kind])

    expect(kinds("const url = 'https://example.com' // home")).toEqual([
      ['const', 'keyword'],
      ['url', 'plain'],
      ['=', 'punctuation'],
      ["'https://example.com'", 'string'],
      ['// home', 'comment']
    ])

    expect(kinds('this.#count')).toEqual([
      ['this', 'keyword'],
      ['.#', 'punctuation'],
      ['count', 'plain']
    ])

    expect(kinds('# install')).toEqual([['# install', 'comment']])
  })
})

describe('tight copy', () => {
  test('marks copy as shortened when a long word was split before the lost text', () => {
    const font = { measure: (value: string) => value.length }
    const lines = wrapMeasuredText({ font, fontSize: 1, maximumLines: 4, maximumWidth: 2, value: 'aaaaaaaa  aa' })

    expect(lines).toEqual(['aa', 'aa', 'aa', 'a…'])
  })

  test('shrinks a range of days instead of cutting it', async () => {
    const event = { day: '24–26', month: 'Oct' }

    expect(copy(await renderSvg({ event, title: 'Summit', variant: 'event' }))).toContain('24–26')
  })

  test('gives up supporting copy before overflowing its region', async () => {
    const title = 'A long title '.repeat(20)

    const layout = (bottom: number): PresetLayout => ({
      footer: false,
      header: false,
      render: ({ copy: draw }) => draw({ bottom, top: 136, width: 1056, x: 72 })
    })

    const svg = await renderSvg(
      { description: 'gyp', layout: 'tight', title },
      {
        layouts: {
          tight: layout(360)
        }
      }
    )

    expect(copy(svg)).toContain('gyp')

    const tight = await renderSvg(
      { description: 'gyp', layout: 'tight', title },
      {
        layouts: {
          tight: layout(240)
        }
      }
    )

    const baselines = [...tight.matchAll(/<text x="[^"]+" y="([^"]+)"/gu)].map(match => Number(match[1]))

    expect(copy(tight)).not.toContain('gyp')

    expect(Math.max(...baselines)).toBeLessThan(240)
  })

  test('loads the uppercase initial of the configured brand', async () => {
    const draw = async (data: PresetCardData, brand: string) => {
      const output = await createPresetRenderer({ brand: { name: brand } })(data, context('png'))

      return sharp(output as Buffer)
        .extract({ height: 90, left: 60, top: 40, width: 70 })
        .raw()
        .toBuffer()
    }

    const configured = await draw({ title: 'Hello' }, 'при')
    const perCard = await draw({ brand: { name: 'при' }, title: 'Hello' }, 'Other')

    expect(configured.equals(perCard)).toBe(true)
  })
})
