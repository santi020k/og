export interface PresetTheme {
  accent: string
  background: string
  foreground: string
  muted: string
  panel: string
}

/** Ready-made palettes. Copy can be read at social-preview size on every one of them. */
export const presetThemes = {
  ember: {
    accent: '#ff9466',
    background: '#1a1210',
    foreground: '#fff4ed',
    muted: '#c9b0a5',
    panel: '#2a1d19'
  },
  forest: {
    accent: '#65f6bd',
    background: '#07110e',
    foreground: '#eafff6',
    muted: '#9ab2a8',
    panel: '#11231d'
  },
  midnight: {
    accent: '#b7a0f8',
    background: '#161719',
    foreground: '#f5f3ed',
    muted: '#a9abae',
    panel: '#232529'
  },
  mono: {
    accent: '#fafafa',
    background: '#0a0a0a',
    foreground: '#fafafa',
    muted: '#a3a3a3',
    panel: '#1c1c1c'
  },
  ocean: {
    accent: '#6cc4ff',
    background: '#0a1424',
    foreground: '#eef6ff',
    muted: '#9db2cc',
    panel: '#14233a'
  },
  paper: {
    accent: '#6d28d9',
    background: '#faf9f6',
    foreground: '#18181b',
    muted: '#52525b',
    panel: '#eceae5'
  },
  sky: {
    accent: '#0369a1',
    background: '#f3f9fd',
    foreground: '#0c1b2a',
    muted: '#475a6b',
    panel: '#dfedf7'
  }
} as const satisfies Record<string, PresetTheme>

export type PresetThemeName = keyof typeof presetThemes
export type PresetThemeInput = Partial<PresetTheme> | PresetThemeName

const isThemeName = (value: string): value is PresetThemeName => Object.hasOwn(presetThemes, value)

/** A name selects a complete palette. An object adjusts whatever palette came before it. */
export const resolveTheme = (...inputs: readonly (PresetThemeInput | undefined)[]): PresetTheme => {
  let theme: PresetTheme = presetThemes.midnight

  for (const input of inputs) {
    if (typeof input === 'string') {
      if (!isThemeName(input)) {
        throw new Error(
          `Unknown preset theme "${String(input)}". Use ${Object.keys(presetThemes).join(', ')}, or pass colors.`
        )
      }

      theme = presetThemes[input]
    } else if (input) {
      theme = { ...theme, ...input }
    }
  }

  return theme
}

/** Red, green and blue from 0 to 1. Only hex colors can be read. */
const parseHex = (color: string): number[] | undefined => {
  const match = /^#(?:([\da-f]{3})|([\da-f]{6}))$/iu.exec(color.trim())

  if (!match) return undefined

  const digits = match[2] ?? (match[1] ?? '').replaceAll(/./gu, '$&$&')

  return [0, 2, 4].map(start => Number.parseInt(digits.slice(start, start + 2), 16) / 255)
}

/** Turn a hex color around the color wheel. Other formats and grays stay as they are. */
export const shiftHue = (color: string, degrees: number): string => {
  const channels = parseHex(color)

  if (!channels) return color

  const [red = 0, green = 0, blue = 0] = channels
  const high = Math.max(...channels)
  const low = Math.min(...channels)
  const range = high - low

  if (!range) return color

  let sector = 4 + (red - green) / range

  if (high === red) sector = (green - blue) / range
  else if (high === green) sector = 2 + (blue - red) / range

  const hue = (sector * 60 + degrees + 720) % 360

  return `#${[5, 3, 1]
    .map(offset => {
      const position = (offset + hue / 60) % 6
      const channel = high - range * Math.max(0, Math.min(position, 4 - position, 1))

      return Math.round(channel * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}

const luminance = (color: string): number | undefined => {
  const channels = parseHex(color)

  if (!channels) return undefined

  const [red = 0, green = 0, blue = 0] = channels.map(channel =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  )

  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

/** Choose the theme color with more contrast on an accent surface. */
export const readableOn = (surface: string, theme: PresetTheme): string => {
  const base = luminance(surface)
  const background = luminance(theme.background)
  const foreground = luminance(theme.foreground)

  if (base === undefined || background === undefined || foreground === undefined) return theme.background

  const contrast = (value: number) => (Math.max(value, base) + 0.05) / (Math.min(value, base) + 0.05)

  return contrast(background) >= contrast(foreground) ? theme.background : theme.foreground
}
