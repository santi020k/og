import { CONTENT_TOP, escapeXml, fitSize, MARGIN, type PresetCanvas, round } from './preset-canvas.js'
import {
  contentBottom,
  FOOTER_HEIGHT,
  fullCopy,
  hasDetails,
  isStacked,
  isTall,
  type LayoutScene,
  limitItems,
  renderFooter,
  renderHeader,
  stackedCopy,
  stackedCopyHeight,
  stackedScale,
  stackedSizes
} from './preset-frame.js'
import { readableOn } from './preset-themes.js'
import type { PresetBar, PresetComparisonSide, PresetStat } from './preset-types.js'

const FIGURE_WEIGHT = 780
const FIGURE_TRACKING = -0.045

interface Figure {
  size: number
  tracking?: number
  weight?: number
}

const figureStyle = ({ size, tracking = FIGURE_TRACKING, weight = FIGURE_WEIGHT }: Figure) => ({
  letterSpacing: size * tracking,
  size,
  weight
})

/** The largest size at which every value fits on one line, shrinking past the candidates down to a minimum. */
const fitFigures = (
  canvas: PresetCanvas,
  values: readonly string[],
  maximumWidth: number,
  sizes: readonly number[],
  minimum: number,
  weight?: number
): number =>
  fitSize(sizes, minimum, maximumWidth, size =>
    Math.max(
      0,
      ...values.map(value => canvas.measure(value, figureStyle(weight === undefined ? { size } : { size, weight })))
    )
  )

const box = (x: number, y: number, width: number, height: number, radius: number, attributes: string): string =>
  `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${radius}" ${attributes}/>`

/** Without an accent bar or details, figures can run down to the bottom margin. */
const openBottom = (scene: LayoutScene): number => (hasDetails(scene) ? contentBottom(scene) : scene.height - 56)
const CHANGE_LEADING = 44
const CHANGE_SIZE = 25
const VERSION_WIDTH = 428
const VERSION_WEIGHT = 850

/** A short changelog beside a version number large enough to read in a feed. */
export const releaseLayout = (scene: LayoutScene): string => {
  const { release } = scene.data

  if (!release) return fullCopy(scene)

  const { accent, canvas, height, width } = scene
  const stacked = isStacked(scene)
  const tall = isTall(scene)
  const bottom = contentBottom(scene)
  const column = stacked ? width - MARGIN * 2 : width - 600
  const changes = limitItems(scene, release.changes, { field: 'release.changes', layout: 'release', limit: 4 })
  const changeSize = tall ? 34 : CHANGE_SIZE
  const leading = tall ? 58 : CHANGE_LEADING
  const listHeight = changes.length ? 26 + changes.length * leading : 0
  const top = stacked ? bottom - stackedCopyHeight(scene) - listHeight : CONTENT_TOP

  const copy = canvas.block({
    bottom: bottom - listHeight,
    maximumDescriptionLines: changes.length ? 1 : 2,
    position: 'top',
    scale: stackedScale(scene),
    sizes: stacked ? stackedSizes(scene) : [68, 60, 54, 48, 42],
    top,
    width: column,
    x: MARGIN
  })

  const kind = { code: true, size: tall ? 27 : 21, weight: 600 }

  const kindWidth = Math.min(
    tall ? 220 : 170,
    Math.max(0, ...changes.map(change => (change.kind ? canvas.measure(change.kind, kind) + (tall ? 32 : 26) : 0)))
  )

  const list = changes
    .map((change, index) => {
      const y = top + copy.height + 26 + leading * (index + 0.5) + changeSize * 0.36
      const text = canvas.line(change.text, { maximumWidth: column - kindWidth, size: changeSize })

      return (
        canvas.text(canvas.line(change.kind ?? '', { ...kind, maximumWidth: kindWidth }), {
          ...kind,
          color: accent,
          x: MARGIN,
          y
        }) + canvas.text(text, { size: changeSize, x: MARGIN + kindWidth, y })
      )
    })
    .join('')

  const spare = Math.max(0, bottom - top - copy.height - listHeight)
  const content = `<g transform="translate(0 ${round(stacked ? spare : spare / 2)})">${copy.svg}${list}</g>`

  if (scene.suppressArt) return content

  const maximumWidth = stacked ? width - MARGIN * 2 : VERSION_WIDTH
  // Stacked copy sits on the footer, so the version gets everything above its measured height.
  const room = bottom - listHeight - copy.height - 56 - CONTENT_TOP

  const sizes = [560, 480, 420, 370, 330, 290, 250, 210, 180, 150, 130, 110, 90, 76, 64].filter(size =>
    stacked ? size * 0.85 <= Math.max(room, 56) : size <= 330
  )

  const style = figureStyle({
    size: fitFigures(canvas, [release.version], maximumWidth, sizes, 40, VERSION_WEIGHT),
    weight: VERSION_WEIGHT
  })

  const version = canvas.line(release.version, { ...style, maximumWidth })
  const color = escapeXml(accent)

  return (
    '<linearGradient id="version" x2="0" y2="1">' +
    `<stop offset="0.1" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="0.3"/></linearGradient>` +
    canvas.text(version, {
      ...style,
      align: stacked ? 'left' : 'right',
      color: 'url(#version)',
      x: stacked ? MARGIN : width - MARGIN,
      y: stacked ? CONTENT_TOP + (room + style.size * 0.73) / 2 : height - 58
    }) +
    content
  )
}

/** Copy column beside the window, which starts further left than other artwork. */
export const SCREENSHOT_COLUMN = 490

const WINDOW_BAR = 44

/** The screenshot itself, out of focus, so the card picks up the colors of the page. */
export const screenshotBackdrop = (scene: LayoutScene): string => {
  if (!scene.image) return ''

  const background = escapeXml(scene.theme.background)
  const width = round(scene.width)
  const height = round(scene.height)

  // Blurred edges fade to transparent. Restoring full opacity keeps their color instead of a dark rim.
  return (
    '<filter id="ambient" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">' +
    '<feGaussianBlur stdDeviation="56"/><feColorMatrix type="saturate" values="1.7"/>' +
    '<feComponentTransfer><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer></filter>' +
    '<linearGradient id="scrim">' +
    `<stop offset="0.2" stop-color="${background}" stop-opacity="0.96"/><stop offset="1" stop-color="${background}" stop-opacity="0.7"/></linearGradient>` +
    `<g filter="url(#ambient)"><rect width="${width}" height="${height}" fill="${escapeXml(scene.presentation.background)}"/>` +
    `<image href="${escapeXml(scene.image)}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/></g>` +
    `<rect width="${width}" height="${height}" fill="url(#scrim)"/>`
  )
}

const screenshotWindow = (scene: LayoutScene, image: string, size: { height: number; width: number }): string => {
  const { accent, canvas, presentation, theme } = scene
  const { background, fit, padding } = presentation
  const { height, width } = size
  const foreground = escapeXml(theme.foreground)
  const address = { maximumWidth: 460, size: 17 }

  const controls = [accent, theme.foreground, theme.foreground]
    .map(
      (color, index) =>
        `<circle cx="${24 + index * 21}" cy="22" r="6" fill="${escapeXml(color)}" opacity="${index ? 0.25 : 1}"/>`
    )
    .join('')

  return (
    box(0, 24, width, height, 18, 'fill="#000000" opacity="0.4" filter="url(#soft)"') +
    `<clipPath id="window">${box(0, 0, width, height, 18, '')}</clipPath><g clip-path="url(#window)">` +
    box(0, 0, width, height, 0, `fill="${escapeXml(theme.panel)}"`) +
    controls +
    canvas.text(canvas.line(scene.data.address ?? scene.domain ?? '', address), {
      color: theme.muted,
      size: address.size,
      x: 94,
      y: 28
    }) +
    box(0, WINDOW_BAR, width, height - WINDOW_BAR, 0, `fill="${escapeXml(background)}"`) +
    `<image href="${escapeXml(image)}" x="${padding}" y="${WINDOW_BAR + padding}" width="${round(width - padding * 2)}" height="${round(height - WINDOW_BAR - padding * 2)}" preserveAspectRatio="${fit === 'contain' ? 'xMidYMid meet' : 'xMinYMin slice'}"/></g>` +
    box(0, 0, width, height, 18, `fill="none" stroke="${foreground}" stroke-opacity="0.22"`)
  )
}

/** A page or app in a tilted window that runs off the canvas. */
export const screenshotLayout = (scene: LayoutScene): string => {
  if (!scene.image) return fullCopy(scene)

  const { canvas, height, image, width } = scene
  const bottom = contentBottom(scene)

  const place = (left: number, windowTop: number, angle: number, frame: { height: number; width: number }) =>
    scene.suppressArt
      ? ''
      : `<g transform="translate(${left} ${windowTop}) rotate(${angle} 0 ${frame.height / 2})">${screenshotWindow(scene, image, frame)}</g>`

  if (isStacked(scene)) {
    const { copy, top: copyTop } = stackedCopy(scene)
    const top = CONTENT_TOP + 48
    const room = copyTop - 48 - top
    const windowWidth = round(width - MARGIN)
    // A page is wider than a story. Center it instead of cropping most of it away.
    const size = { height: round(Math.min(room, windowWidth * 0.72)), width: windowWidth }
    const y = round(top + (room - size.height) / 2)

    return place(MARGIN, y, -2, size) + copy
  }

  const size = { height: 582, width: 860 }
  const x = round(width - 590)
  const y = round(170 + (height - 630) / 2)

  return (
    place(x, y, -4, size) +
    canvas.copy({
      bottom,
      maximumTitleLines: 4,
      sizes: [60, 54, 48, 42],
      top: CONTENT_TOP,
      width: SCREENSHOT_COLUMN + width - 1200,
      x: MARGIN
    })
  )
}

const PANEL_GAP = 20
const PANEL_PADDING = 50

/** Two figures side by side, with the result on the accent color. */
export const compareLayout = (scene: LayoutScene): string => {
  const { compare } = scene.data

  if (!compare) return fullCopy(scene)

  const { accent, canvas, theme, width } = scene
  const stacked = isStacked(scene)
  const bottom = openBottom(scene)
  const available = width - MARGIN * 2

  const copy = canvas.block({
    bottom: bottom - (stacked ? 480 : 236),
    maximumDescriptionLines: 1,
    maximumTitleLines: 2,
    position: 'top',
    sizes: stacked ? [80, 68, 60, 52, 46] : [62, 54, 48, 42, 38, 34],
    top: CONTENT_TOP,
    width: available,
    x: MARGIN
  })

  const top = CONTENT_TOP + copy.height + 34
  const panelWidth = stacked ? available : (available - PANEL_GAP) / 2
  const panelHeight = stacked ? (bottom - top - PANEL_GAP) / 2 : bottom - top
  const textWidth = panelWidth - PANEL_PADDING * 2
  const noted = Boolean(compare.before.note ?? compare.after.note)

  const size = fitFigures(
    canvas,
    [compare.before.value, compare.after.value],
    textWidth,
    [...(stacked ? [200, 172, 148] : []), 124, 108, 92, 80, 68, 58, 50, 42, 36].filter(
      candidate => candidate <= Math.max(36, panelHeight - (noted ? 138 : 98))
    ),
    28
  )

  const panel = (side: PresetComparisonSide, after: boolean): string => {
    const x = MARGIN + (after && !stacked ? panelWidth + PANEL_GAP : 0)
    const y = top + (after && stacked ? panelHeight + PANEL_GAP : 0)
    const on = readableOn(accent, theme)
    const quiet = after ? on : theme.muted
    const label = { size: 24, weight: 650 }
    const note = { maximumWidth: textWidth, size: 23 }
    const figure = figureStyle({ size })

    return (
      box(x, y, panelWidth, panelHeight, 28, `fill="${escapeXml(after ? accent : theme.panel)}"`) +
      canvas.text(canvas.line(side.label, { ...label, maximumWidth: textWidth }), {
        ...label,
        color: quiet,
        x: x + PANEL_PADDING,
        y: y + 54
      }) +
      canvas.text(canvas.line(side.value, { ...figure, maximumWidth: textWidth }), {
        ...figure,
        color: after ? on : theme.foreground,
        x: x + PANEL_PADDING,
        y: y + panelHeight - (noted ? 66 + size * 0.23 : 42)
      }) +
      canvas.text(canvas.line(side.note ?? '', note), {
        color: quiet,
        size: note.size,
        x: x + PANEL_PADDING,
        y: y + panelHeight - 36
      })
    )
  }

  const centerY = stacked ? top + panelHeight + PANEL_GAP / 2 : top + panelHeight / 2

  return (
    copy.svg +
    panel(compare.before, false) +
    panel(compare.after, true) +
    `<g transform="translate(${round(width / 2)} ${round(centerY)})${stacked ? ' rotate(90)' : ''}">` +
    `<circle r="30" fill="${escapeXml(theme.foreground)}" stroke="${escapeXml(theme.background)}" stroke-width="10"/>` +
    `<path d="M-10 0h20M1-9l9 9-9 9" fill="none" stroke="${escapeXml(theme.background)}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></g>`
  )
}

const barValue = (item: PresetBar): string => item.value ?? String(item.amount)

/** Horizontal bars on a shared zero baseline, each labeled with its own figure. */
export const chartLayout = (scene: LayoutScene): string => {
  const bars = limitItems(scene, scene.data.chart, { field: 'chart', layout: 'chart', limit: 5 })

  if (!bars.length) return fullCopy(scene)

  if (bars.some(item => !Number.isFinite(item.amount) || item.amount < 0)) {
    throw new Error('Preset chart amounts must be zero or more.')
  }

  const { accent, canvas, theme, width } = scene
  const stacked = isStacked(scene)
  const bottom = openBottom(scene)
  const available = width - MARGIN * 2
  const gap = stacked ? 28 : 14
  const gaps = gap * (bars.length - 1)

  const copy = canvas.block({
    bottom: bottom - 34 - gaps - bars.length * 40,
    maximumDescriptionLines: 1,
    maximumTitleLines: 2,
    position: 'top',
    sizes: stacked ? [80, 68, 60, 52, 46] : [62, 54, 48, 42, 38],
    top: CONTENT_TOP,
    width: available,
    x: MARGIN
  })

  const top = CONTENT_TOP + copy.height + 34
  const rowHeight = Math.min(stacked ? 150 : 76, (bottom - top - gaps) / bars.length)
  const spare = bottom - top - gaps - rowHeight * bars.length
  const start = top + (stacked ? spare / 2 : spare)
  const highlighted = bars.some(item => item.highlight)

  const isHighlighted = (item: PresetBar, index: number) =>
    highlighted ? item.highlight === true : index === bars.length - 1

  const label = (lead: boolean) => ({ size: 23, weight: lead ? 650 : 450 })
  const value = (lead: boolean) => figureStyle({ size: lead ? 34 : 27, tracking: -0.02, weight: 750 })

  const labelWidth = Math.min(
    available * 0.32,
    Math.max(...bars.map((item, index) => canvas.measure(item.label, label(isHighlighted(item, index)))))
  )

  const valueWidth = Math.min(
    available * 0.3,
    Math.max(...bars.map((item, index) => canvas.measure(barValue(item), value(isHighlighted(item, index)))))
  )

  const x = MARGIN + labelWidth + 28
  const track = available - labelWidth - 28 - valueWidth - 20
  const maximum = Math.max(...bars.map(item => item.amount))

  return (
    copy.svg +
    bars
      .map((item, index) => {
        const lead = isHighlighted(item, index)
        const y = start + index * (rowHeight + gap)
        const length = maximum ? (track * item.amount) / maximum : 0
        const middle = y + rowHeight / 2
        const labelStyle = label(lead)
        const valueStyle = value(lead)

        return (
          canvas.text(canvas.line(item.label, { ...labelStyle, maximumWidth: labelWidth + 1 }), {
            ...labelStyle,
            color: lead ? theme.foreground : theme.muted,
            x: MARGIN,
            y: middle + 8
          }) +
          box(
            x,
            y,
            length,
            rowHeight,
            Math.min(12, round(length / 2)),
            `fill="${escapeXml(accent)}" opacity="${lead ? 1 : 0.32}"`
          ) +
          canvas.text(canvas.line(barValue(item), { ...valueStyle, maximumWidth: valueWidth + 1 }), {
            ...valueStyle,
            color: lead ? accent : theme.foreground,
            x: x + length + 20,
            y: middle + valueStyle.size * 0.36
          })
        )
      })
      .join('')
  )
}

const BENTO_EDGE = 28
const BENTO_GAP = 16
const BENTO_PADDING = MARGIN - BENTO_EDGE

interface Area {
  height: number
  width: number
  x: number
  y: number
}

/** A title tile on the accent color with smaller tiles for the description and figures. */
export const bentoLayout = (scene: LayoutScene): string => {
  const { accent, canvas, data, theme } = scene
  const stacked = isStacked(scene)
  const stats = limitItems(scene, data.stats, { field: 'stats', layout: 'bento', limit: 4 })
  const width = scene.width - BENTO_EDGE * 2
  const height = scene.height - BENTO_EDGE * 2
  const side = stacked ? undefined : stats[0]
  const small = side ? stats.slice(1) : stats

  const tiles = [
    ...(data.description ? [{ copy: data.description, span: 2 }] : []),
    ...small.map(stat => ({ span: 1, stat }))
  ]

  /** Place tiles in rows. The last tile of a row takes whatever the row has left. */
  const columns = stacked
    ? 2
    : Math.max(
        1,
        tiles.reduce((total, tile) => total + tile.span, 0)
      )
  const rows: (typeof tiles)[] = []
  let used = columns

  for (const tile of tiles) {
    if (used + tile.span > columns) {
      rows.push([])

      used = 0
    }

    rows.at(-1)?.push(tile)

    used += tile.span
  }

  const rowHeight = stacked ? Math.min(230, height * 0.19) : (height - BENTO_GAP * 2) / 3
  const heroHeight = height - rows.length * (rowHeight + BENTO_GAP)
  const unit = (width - BENTO_GAP * 3) / 4
  const heroWidth = side ? width - unit - BENTO_GAP : width
  const heroBottom = BENTO_EDGE + heroHeight
  const on = readableOn(accent, theme)
  const inverted = { accent: on, background: accent, foreground: on, muted: on, panel: accent }

  const hero: LayoutScene = {
    ...scene,
    accent: on,
    canvas: scene.paint({ accent: on, theme: inverted }),
    theme: inverted,
    width: BENTO_EDGE + heroWidth - BENTO_PADDING + MARGIN
  }

  // Shade away from the text color, so the gradient can only add contrast.
  const shade = escapeXml(on === theme.background ? theme.foreground : theme.background)
  const detailed = hasDetails(scene)

  const title =
    box(BENTO_EDGE, BENTO_EDGE, heroWidth, heroHeight, 30, `fill="${escapeXml(accent)}"`) +
    `<linearGradient id="sheen" x2="1" y2="0.6"><stop stop-color="${shade}" stop-opacity="0"/><stop offset="1" stop-color="${shade}" stop-opacity="0.24"/></linearGradient>` +
    box(BENTO_EDGE, BENTO_EDGE, heroWidth, heroHeight, 30, 'fill="url(#sheen)"') +
    renderHeader(hero) +
    (detailed ? renderFooter({ ...hero, height: heroBottom + 12 }, { wide: true }) : '') +
    hero.canvas.block({
      bottom: heroBottom - (detailed ? 98 : 36),
      leading: 1,
      maximumDescriptionLines: 0,
      position: 'bottom',
      sizes: stacked ? [124, 108, 92, 80, 68, 58] : [88, 80, 72, 64, 56, 48, 42, 38],
      top: CONTENT_TOP,
      tracking: -0.035,
      width: heroWidth - BENTO_PADDING * 2,
      x: MARGIN
    }).svg

  const panel = (x: number, y: number, tileWidth: number, tileHeight: number) =>
    box(x, y, tileWidth, tileHeight, 26, `fill="${escapeXml(theme.panel)}"`)

  const figure = (stat: PresetStat, area: Area, large = false) => {
    const maximumWidth = area.width - 52
    const sizes = large ? [130, 112, 96, 80, 66, 54, 44, 36] : [64, 56, 48, 40, 34, 28]
    const style = figureStyle({ size: fitFigures(canvas, [stat.value], maximumWidth, sizes, large ? 24 : 20) })
    const lines = canvas.wrap(stat.label, { maximumLines: large ? 4 : 2, maximumWidth, size: 21 })

    return (
      panel(area.x, area.y, area.width, area.height) +
      canvas.text(canvas.line(stat.value, { ...style, maximumWidth }), {
        ...style,
        color: accent,
        x: area.x + 26,
        y: area.y + 26 + style.size * 0.76
      }) +
      lines
        .map((value, index) =>
          canvas.text(value, {
            color: theme.muted,
            size: 21,
            x: area.x + 26,
            y: area.y + area.height - 28 - (lines.length - 1 - index) * 28
          })
        )
        .join('')
    )
  }

  const description = (value: string, area: Area) => {
    const lines = canvas.wrap(value, { balance: true, maximumLines: 3, maximumWidth: area.width - 68, size: 25 })

    return (
      panel(area.x, area.y, area.width, area.height) +
      lines
        .map((line, index) =>
          canvas.text(line, {
            size: 25,
            x: area.x + 34,
            y: area.y + area.height / 2 + 9 + (index - (lines.length - 1) / 2) * 35
          })
        )
        .join('')
    )
  }

  const grid = rows
    .map((row, rowIndex) => {
      const y = heroBottom + BENTO_GAP + rowIndex * (rowHeight + BENTO_GAP)
      const column = (width - BENTO_GAP * (columns - 1)) / columns
      let x = BENTO_EDGE

      return row
        .map((tile, index) => {
          const tileWidth =
            index === row.length - 1 ? BENTO_EDGE + width - x : column * tile.span + BENTO_GAP * (tile.span - 1)

          const area = { height: rowHeight, width: tileWidth, x, y }

          x += tileWidth + BENTO_GAP

          return 'stat' in tile ? figure(tile.stat, area) : description(tile.copy, area)
        })
        .join('')
    })
    .join('')

  return (
    title +
    (side
      ? figure(side, { height: heroHeight, width: unit, x: BENTO_EDGE + heroWidth + BENTO_GAP, y: BENTO_EDGE }, true)
      : '') +
    grid
  )
}

/** One large title over light beams. */
export const posterLayout = (scene: LayoutScene): string => {
  const { height, width } = scene
  const bottom = height - FOOTER_HEIGHT - (hasDetails(scene) ? 4 : 0)

  const copy = scene.canvas.block({
    bottom,
    leading: 0.98,
    position: 'bottom',
    sizes: height > 900 ? [176, 152, 132, 114, 98, 84, 72] : [140, 124, 108, 94, 82, 70, 60],
    top: CONTENT_TOP,
    tracking: -0.045,
    width: width - MARGIN * 2,
    x: MARGIN
  })

  // A long title climbs into the brightest beams, so the shade behind it follows its height.
  const top = round(Math.max(0, bottom - copy.height - 110))
  const background = escapeXml(scene.theme.background)

  return (
    `<linearGradient id="shade" x2="0" y2="1"><stop stop-color="${background}" stop-opacity="0"/><stop offset="${round(120 / (height - top))}" stop-color="${background}" stop-opacity="0.62"/><stop offset="1" stop-color="${background}"/></linearGradient>` +
    `<rect y="${top}" width="${round(width)}" height="${round(height - top)}" fill="url(#shade)"/>${copy.svg}`
  )
}
