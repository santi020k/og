import { resolveBrowserTags, type SiteBrowserOptions, type SiteColorScheme, type SiteIcon } from './browser-tags.js'
import {
  type PageMetadata,
  type PageOpenGraphType,
  resolvePageMetadata,
  type SiteMetadataOptions,
  type TwitterCardType
} from './metadata.js'

export interface NextImageMetadata {
  alt: string
  height: number
  secureUrl?: string
  type?: string
  url: string
  width: number
}

interface NextOpenGraphBaseMetadata {
  alternateLocale?: string[]
  description: string
  images?: NextImageMetadata[]
  locale: string
  siteName?: string
  title: string
  url: string
}

export type NextOpenGraphMetadata = NextOpenGraphBaseMetadata &
  (
    | {
        authors?: string[]
        modifiedTime?: string
        publishedTime?: string
        section?: string
        tags?: string[]
        type: 'article'
      }
    | { type: Exclude<PageOpenGraphType, 'article'> }
  )

export interface NextTwitterMetadata {
  card: TwitterCardType
  creator?: string
  description: string
  images?: NextImageMetadata[]
  site?: string
  title: string
}

export interface NextIconDescriptor {
  sizes?: string
  type?: string
  url: string
}

/** Next.js reads browser colors from the viewport export instead of metadata. */
export interface NextCompatibleViewport {
  colorScheme?: SiteColorScheme
  themeColor?: { color: string; media?: string }[]
}

export interface NextCompatibleMetadata {
  alternates: { canonical: string; languages?: Readonly<Record<string, string>> }
  authors?: { name: string }[]
  description: string
  icons?: { apple?: NextIconDescriptor[]; icon?: NextIconDescriptor[] }
  keywords?: string[]
  manifest?: string
  metadataBase: URL
  openGraph: NextOpenGraphMetadata
  other?: { 'twitter:url': string }
  robots: NextRobotsMetadata
  title: string
  twitter: NextTwitterMetadata
}

export interface NextRobotsMetadata {
  follow: boolean
  index: boolean
  'max-image-preview': 'large' | 'none' | 'standard'
  'max-snippet': number
  'max-video-preview': number
}

const formattedDate = (value: Date | string | undefined): string | undefined => {
  if (!value) return undefined

  const date = value instanceof Date ? value : new Date(value)

  if (Number.isNaN(date.valueOf())) throw new Error('Article metadata contains an invalid date')

  return date.toISOString()
}

const nextIcons = (icons: readonly SiteIcon[]): NextIconDescriptor[] =>
  icons.map(({ href, ...icon }) => ({ ...icon, url: href }))

/** Create the Next.js viewport export for the site's browser colors. */
export const toNextViewport = (options: SiteBrowserOptions): NextCompatibleViewport => {
  const { colorScheme, themeColors } = resolveBrowserTags(options)

  return {
    ...(colorScheme ? { colorScheme } : {}),
    ...(themeColors.length > 0 ? { themeColor: themeColors.map(color => ({ ...color })) } : {})
  }
}

/** Convert a portable page definition to the shape accepted by the Next.js Metadata API. */
export const toNextMetadata = (page: PageMetadata, options: SiteMetadataOptions): NextCompatibleMetadata => {
  const metadata = resolvePageMetadata(page, options)
  const { appleIcons, icons, manifest } = resolveBrowserTags(options)

  const images: NextImageMetadata[] | undefined = metadata.image
    ? [
        {
          ...metadata.image,
          ...(metadata.image.url.startsWith('https://') ? { secureUrl: metadata.image.url } : {})
        }
      ]
    : undefined

  const publishedTime = formattedDate(metadata.article?.publishedTime)
  const modifiedTime = formattedDate(metadata.article?.modifiedTime)

  const openGraphBase: NextOpenGraphBaseMetadata = {
    ...(metadata.alternateLocales.length > 0 ? { alternateLocale: [...metadata.alternateLocales] } : {}),
    description: metadata.socialDescription ?? metadata.description,
    ...(images ? { images } : {}),
    locale: metadata.locale,
    ...(metadata.siteName ? { siteName: metadata.siteName } : {}),
    title: metadata.socialTitle ?? metadata.title,
    url: metadata.canonical
  }

  const openGraph: NextOpenGraphMetadata =
    metadata.type === 'article'
      ? {
          ...openGraphBase,
          ...(metadata.article?.authors ? { authors: [...metadata.article.authors] } : {}),
          ...(modifiedTime ? { modifiedTime } : {}),
          ...(publishedTime ? { publishedTime } : {}),
          ...(metadata.article?.section ? { section: metadata.article.section } : {}),
          ...(metadata.article?.tags ? { tags: [...metadata.article.tags] } : {}),
          type: 'article'
        }
      : {
          ...openGraphBase,
          type: metadata.type
        }

  return {
    alternates: {
      canonical: metadata.canonical,
      ...(metadata.alternates.length > 0
        ? {
            languages: Object.fromEntries(metadata.alternates.map(alternate => [alternate.language, alternate.href]))
          }
        : {})
    },
    ...(metadata.authors.length > 0 ? { authors: metadata.authors.map(name => ({ name })) } : {}),
    description: metadata.description,
    ...(icons.length > 0 || appleIcons.length > 0
      ? {
          icons: {
            ...(appleIcons.length > 0 ? { apple: nextIcons(appleIcons) } : {}),
            ...(icons.length > 0 ? { icon: nextIcons(icons) } : {})
          }
        }
      : {}),
    ...(metadata.keywords.length > 0 ? { keywords: [...metadata.keywords] } : {}),
    ...(manifest ? { manifest } : {}),
    metadataBase: new URL(metadata.siteUrl),
    openGraph,
    other: { 'twitter:url': metadata.canonical },
    robots: {
      follow: metadata.robots.follow,
      index: metadata.robots.index,
      'max-image-preview': metadata.robots.maxImagePreview,
      'max-snippet': metadata.robots.maxSnippet,
      'max-video-preview': metadata.robots.maxVideoPreview
    },
    title: metadata.title,
    twitter: {
      card: metadata.twitter.card,
      ...(metadata.twitter.creator ? { creator: metadata.twitter.creator } : {}),
      description: openGraphBase.description,
      ...(images ? { images } : {}),
      ...(metadata.twitter.site ? { site: metadata.twitter.site } : {}),
      title: openGraphBase.title
    }
  }
}
