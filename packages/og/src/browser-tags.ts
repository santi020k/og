import { isCssColor } from './css-color.js'

/** An icon link, as a page declares it or as site metadata describes it. */
export interface SiteIcon {
  href: string
  /** Declared sizes, such as "32x32 48x48" or "any". */
  sizes?: string
  type?: string
}

export interface SiteIconsMetadata {
  /** Replaces the generated Apple touch icon. */
  apple?: readonly SiteIcon[]
  /** Replaces the generated favicons. */
  icon?: readonly SiteIcon[]
  /** Public folder that contains the generated icons. Defaults to the site root. */
  publicPath?: string
}

export type SiteColorScheme = 'dark' | 'dark light' | 'light' | 'light dark' | 'only light'

export interface SiteBrowserOptions {
  /** Color schemes supported by the site. */
  colorScheme?: SiteColorScheme
  /** Link the icon set that generate() writes, or describe your own icons. */
  icons?: boolean | SiteIconsMetadata
  /** Link the generated site.webmanifest, or another manifest URL. */
  manifest?: boolean | string
  /** One browser color, or one for each system theme. */
  themeColor?: string | Readonly<{ dark: string; light: string }>
}

export interface ResolvedBrowserTags {
  appleIcons: readonly SiteIcon[]
  colorScheme?: SiteColorScheme
  icons: readonly SiteIcon[]
  manifest?: string
  themeColors: readonly Readonly<{ color: string; media?: string }>[]
}

const publicFolder = (value = '/'): string => {
  const trimmed = value.replace(/\/+$/u, '')

  return /^https?:\/\//iu.test(trimmed) ? `${trimmed}/` : `/${trimmed.replace(/^\/+/u, '')}/`.replace('//', '/')
}

const assertIcons = (icons: readonly SiteIcon[]): readonly SiteIcon[] => {
  if (icons.some(({ href }) => !href.trim())) throw new Error('Every icon needs an href.')

  return icons
}

/** Resolve icons, manifest and browser colors shared by the HTML and Next.js adapters. */
export const resolveBrowserTags = (options: SiteBrowserOptions): ResolvedBrowserTags => {
  const { colorScheme, themeColor } = options
  const custom = typeof options.icons === 'object' ? options.icons : {}
  const folder = publicFolder(custom.publicPath)
  const manifest = options.manifest === true ? `${folder}site.webmanifest` : options.manifest
  // Custom lists describe the whole set, so do not mix them with files that may not exist.
  const generated = Boolean(options.icons) && !custom.icon && !custom.apple

  const themeColors =
    typeof themeColor === 'object'
      ? [
          { color: themeColor.light, media: '(prefers-color-scheme: light)' },
          { color: themeColor.dark, media: '(prefers-color-scheme: dark)' }
        ]
      : [...(themeColor === undefined ? [] : [{ color: themeColor }])]

  for (const { color } of themeColors) {
    if (!isCssColor(color)) throw new Error(`themeColor must be a CSS color: ${color}`)
  }

  return {
    appleIcons: generated
      ? [{ href: `${folder}apple-touch-icon.png`, sizes: '180x180' }]
      : assertIcons(custom.apple ?? []),
    ...(colorScheme ? { colorScheme } : {}),
    icons: generated
      ? [
          { href: `${folder}favicon.ico`, sizes: '16x16 32x32 48x48' },
          { href: `${folder}favicon.svg`, sizes: 'any', type: 'image/svg+xml' }
        ]
      : assertIcons(custom.icon ?? []),
    ...(manifest ? { manifest } : {}),
    themeColors
  }
}
