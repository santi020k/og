import { resolveBrowserTags, type SiteBrowserOptions } from './browser-tags.js'
import { assertText, httpUrl, isoDateString } from './metadata-values.js'
import { type PathCardOptions, pathnameOutput } from './route-output.js'
import type { JsonLdNode } from './schema.js'
import type { OgCard, OgSourceCollection } from './types.js'

export type { SiteBrowserOptions, SiteColorScheme, SiteIcon, SiteIconsMetadata } from './browser-tags.js'

export type PageOpenGraphType = 'article' | 'profile' | 'website'
export type TwitterCardType = 'summary' | 'summary_large_image'

export interface PageArticleMetadata {
  authors?: readonly string[]
  modifiedTime?: Date | string
  publishedTime?: Date | string
  section?: string
  tags?: readonly string[]
}

export interface PageImageMetadata {
  /** Accessible description of the social image. */
  alt: string
  /** Generated path relative to the configured Open Graph output directory. */
  output?: string
  /** Public image URL. Derived from output and publicImagePath when omitted. */
  url?: string | URL
  height?: number
  type?: string
  width?: number
}

export interface PageAlternateMetadata {
  /** Absolute or site-relative alternate URL. */
  href: string | URL
  /** BCP 47 language tag or x-default. */
  language: string
}

export interface PageRobotsMetadata {
  follow?: boolean
  index?: boolean
  maxImagePreview?: 'large' | 'none' | 'standard'
  maxSnippet?: number
  maxVideoPreview?: number
}

export interface PageTwitterMetadata {
  card?: TwitterCardType
  creator?: string
  site?: string
}

export type JsonLdArticleType = 'Article' | 'BlogPosting' | 'NewsArticle' | 'TechArticle'

export interface PageBreadcrumb {
  /** Absolute or site-relative URL. Defaults to the page itself. */
  href?: string | URL
  name: string
}

export interface PageJsonLdOptions {
  /** Schema.org type of an article page's main node. Defaults to Article. */
  articleType?: JsonLdArticleType
  /** The trail from the homepage to this page, ending with the page itself. */
  breadcrumbs?: readonly PageBreadcrumb[]
  /** Extra Schema.org nodes, such as recipes from @santi020k/og/schema, added to the page's graph. */
  nodes?: readonly JsonLdNode[]
}

export interface SitePublisherMetadata {
  /** Absolute or site-relative logo URL. */
  logo?: string | URL
  name: string
  /** Profiles of the publisher on other sites. */
  sameAs?: readonly (string | URL)[]
  type?: 'Organization' | 'Person'
  /** Defaults to the site URL. */
  url?: string | URL
}

export interface SiteJsonLdOptions {
  publisher?: SitePublisherMetadata
}

/** Portable page information shared by HTML metadata and social-card generation. */
export interface PageMetadata {
  /** Language-specific page URLs emitted as hreflang links and Next.js alternates. */
  alternates?: readonly PageAlternateMetadata[]
  article?: PageArticleMetadata
  authors?: readonly string[]
  canonical?: string | URL
  description: string
  image?: PageImageMetadata
  /** Structured data options, or false to leave JSON-LD out of this page's head. */
  jsonLd?: false | PageJsonLdOptions
  keywords?: readonly string[]
  locale?: string
  alternateLocales?: readonly string[]
  pathname: string
  robots?: PageRobotsMetadata
  /** JSON-LD @type values that the built page audit should require. */
  schemaTypes?: readonly string[]
  /** Optional copy shared by Open Graph, X and default card data. */
  socialDescription?: string
  /** A complete social title, without the document title template. */
  socialTitle?: string
  title: string
  twitter?: PageTwitterMetadata
  type?: PageOpenGraphType
}

export interface SiteMetadataOptions extends SiteBrowserOptions {
  defaultImage?: PageImageMetadata
  /** Add generated JSON-LD to every head output. Pages can opt out with jsonLd: false. */
  jsonLd?: boolean | SiteJsonLdOptions
  locale?: string
  publicImagePath?: string
  siteName?: string
  siteUrl: string | URL
  titleTemplate?: string
  twitter?: PageTwitterMetadata
}

export interface ResolvedPageImageMetadata {
  alt: string
  height: number
  type?: string
  url: string
  width: number
}

export interface ResolvedPageMetadata {
  alternates: readonly Readonly<{ href: string; language: string }>[]
  alternateLocales: readonly string[]
  article?: PageArticleMetadata
  authors: readonly string[]
  canonical: string
  description: string
  image?: ResolvedPageImageMetadata
  keywords: readonly string[]
  locale: string
  robots: Required<PageRobotsMetadata>
  siteName?: string
  siteUrl: string
  socialDescription?: string
  socialTitle?: string
  title: string
  twitter: Required<Pick<PageTwitterMetadata, 'card'>> & Omit<PageTwitterMetadata, 'card'>
  type: PageOpenGraphType
}

export interface MetadataTitleTag {
  content: string
  tag: 'title'
}

export interface MetadataLinkTag {
  href: string
  hreflang?: string
  rel: 'alternate' | 'apple-touch-icon' | 'canonical' | 'icon' | 'manifest'
  sizes?: string
  tag: 'link'
  type?: string
}

export interface MetadataMetaTag {
  content: string
  media?: string
  name?: string
  property?: string
  tag: 'meta'
}

export type MetadataTag = MetadataLinkTag | MetadataMetaTag | MetadataTitleTag

export interface PageCardData {
  description: string
  title: string
}

export interface PageCardOptions<T> extends PathCardOptions {
  aliases?: OgCard<T>['aliases']
  data?: (page: PageMetadata) => T
  height?: number
  output?: string
  outputDirectory?: string
  sources?: OgSourceCollection
  width?: number
}

const imageTypes: Readonly<Record<string, string>> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
}

const positiveDimension = (value: number | undefined, fallback: number, field: string): number => {
  const dimension = value ?? fallback

  if (!Number.isInteger(dimension) || dimension <= 0) {
    throw new Error(`${field} must be a positive integer`)
  }

  return dimension
}

const applyTitleTemplate = (title: string, template: string | undefined): string => {
  if (!template) return title

  if (!template.includes('%s')) throw new Error('titleTemplate must include %s')

  return template.replaceAll('%s', title)
}

const publicImageUrl = (
  image: PageImageMetadata,
  page: PageMetadata,
  options: SiteMetadataOptions,
  siteUrl: URL
): URL => {
  if (image.url) return httpUrl(image.url, siteUrl, 'image.url')

  const output = image.output ?? pathnameOutput(page.pathname)
  const publicPath = options.publicImagePath?.replace(/^\/+|\/+$/gu, '') ?? 'og'

  return new URL(`/${[publicPath, output].filter(Boolean).join('/')}`, siteUrl)
}

const resolveImage = (
  page: PageMetadata,
  options: SiteMetadataOptions,
  siteUrl: URL
): ResolvedPageImageMetadata | undefined => {
  const image = page.image ?? options.defaultImage

  if (!image) return undefined

  assertText(image.alt, 'image.alt')

  const url = publicImageUrl(image, page, options, siteUrl)
  const type = image.type ?? imageTypes[/\.[^./]+$/u.exec(url.pathname)?.[0].toLowerCase() ?? '']

  return {
    alt: image.alt,
    height: positiveDimension(image.height, 630, 'image.height'),
    ...(type ? { type } : {}),
    url: url.href,
    width: positiveDimension(image.width, 1200, 'image.width')
  }
}

/** Preserve type inference while validating a reusable page definition. */
export const definePageMetadata = <T extends PageMetadata>(page: T): T => {
  assertText(page.pathname, 'pathname')

  assertText(page.title, 'title')

  assertText(page.description, 'description')

  if (page.socialDescription !== undefined) assertText(page.socialDescription, 'socialDescription')

  if (page.socialTitle !== undefined) assertText(page.socialTitle, 'socialTitle')

  if (page.type !== undefined && !['article', 'profile', 'website'].includes(page.type)) {
    throw new Error('Open Graph type must be article, profile or website.')
  }

  if (page.image) assertText(page.image.alt, 'image.alt')

  return page
}

/** Resolve URLs, defaults, image details, and title composition for a page. */
export const resolvePageMetadata = (page: PageMetadata, options: SiteMetadataOptions): ResolvedPageMetadata => {
  definePageMetadata(page)

  const siteUrl = httpUrl(options.siteUrl, undefined, 'siteUrl')
  const canonical = httpUrl(page.canonical ?? page.pathname, siteUrl, 'canonical')
  const type = page.type ?? (page.article ? 'article' : 'website')
  const twitter = { ...options.twitter, ...page.twitter }
  const image = resolveImage(page, options, siteUrl)
  const languages = new Set<string>()

  const alternates = (page.alternates ?? []).map(alternate => {
    assertText(alternate.language, 'alternates.language')

    const language = alternate.language.toLowerCase()

    if (languages.has(language)) throw new Error(`Duplicate alternate language: ${alternate.language}`)

    languages.add(language)

    return {
      href: httpUrl(alternate.href, siteUrl, 'alternates.href').href,
      language: alternate.language
    }
  })

  canonical.hash = ''

  if (page.article && type !== 'article') {
    throw new Error('article metadata requires the Open Graph article type')
  }

  if (twitter.creator) assertText(twitter.creator, 'twitter.creator')

  if (twitter.site) assertText(twitter.site, 'twitter.site')

  return {
    alternates,
    alternateLocales: page.alternateLocales ?? [],
    ...(page.article ? { article: page.article } : {}),
    authors: page.authors ?? page.article?.authors ?? [],
    canonical: canonical.href,
    description: page.description,
    ...(image ? { image } : {}),
    keywords: page.keywords ?? [],
    locale: page.locale ?? options.locale ?? 'en_US',
    robots: {
      follow: page.robots?.follow ?? true,
      index: page.robots?.index ?? true,
      maxImagePreview: page.robots?.maxImagePreview ?? 'large',
      maxSnippet: page.robots?.maxSnippet ?? -1,
      maxVideoPreview: page.robots?.maxVideoPreview ?? -1
    },
    ...(options.siteName ? { siteName: options.siteName } : {}),
    siteUrl: siteUrl.href,
    ...(page.socialDescription ? { socialDescription: page.socialDescription } : {}),
    ...(page.socialTitle ? { socialTitle: page.socialTitle } : {}),
    title: applyTitleTemplate(page.title, options.titleTemplate),
    twitter: {
      card: twitter.card ?? (image ? 'summary_large_image' : 'summary'),
      ...(twitter.creator ? { creator: twitter.creator } : {}),
      ...(twitter.site ? { site: twitter.site } : {})
    },
    type
  }
}

const robotsContent = (robots: Required<PageRobotsMetadata>): string =>
  [
    robots.index ? 'index' : 'noindex',
    robots.follow ? 'follow' : 'nofollow',
    `max-image-preview:${robots.maxImagePreview}`,
    `max-snippet:${robots.maxSnippet}`,
    `max-video-preview:${robots.maxVideoPreview}`
  ].join(', ')

const metaName = (name: string, content: string): MetadataMetaTag => ({ content, name, tag: 'meta' })
const metaProperty = (property: string, content: string): MetadataMetaTag => ({ content, property, tag: 'meta' })

const browserTags = (options: SiteBrowserOptions): MetadataTag[] => {
  const { appleIcons, colorScheme, icons, manifest, themeColors } = resolveBrowserTags(options)

  return [
    ...icons.map(icon => ({ ...icon, rel: 'icon' as const, tag: 'link' as const })),
    ...appleIcons.map(icon => ({ ...icon, rel: 'apple-touch-icon' as const, tag: 'link' as const })),
    ...(manifest ? [{ href: manifest, rel: 'manifest' as const, tag: 'link' as const }] : []),
    ...themeColors.map(({ color, media }) => ({ ...metaName('theme-color', color), ...(media ? { media } : {}) })),
    ...(colorScheme ? [metaName('color-scheme', colorScheme)] : [])
  ]
}

/** Create stable, renderer-neutral descriptors for HTML metadata. */
export const createMetaTags = (page: PageMetadata, options: SiteMetadataOptions): MetadataTag[] => {
  const metadata = resolvePageMetadata(page, options)
  const socialTitle = metadata.socialTitle ?? metadata.title
  const socialDescription = metadata.socialDescription ?? metadata.description

  const tags: MetadataTag[] = [
    { content: metadata.title, tag: 'title' },
    metaName('description', metadata.description),
    { href: metadata.canonical, rel: 'canonical', tag: 'link' },
    metaName('robots', robotsContent(metadata.robots))
  ]

  for (const alternate of metadata.alternates) {
    tags.push({ href: alternate.href, hreflang: alternate.language, rel: 'alternate', tag: 'link' })
  }

  for (const author of metadata.authors) tags.push(metaName('author', author))

  if (metadata.keywords.length > 0) tags.push(metaName('keywords', metadata.keywords.join(', ')))

  tags.push(
    metaProperty('og:type', metadata.type),
    metaProperty('og:title', socialTitle),
    metaProperty('og:description', socialDescription),
    metaProperty('og:url', metadata.canonical),
    metaProperty('og:locale', metadata.locale)
  )

  if (metadata.siteName) tags.push(metaProperty('og:site_name', metadata.siteName))

  for (const locale of metadata.alternateLocales) tags.push(metaProperty('og:locale:alternate', locale))

  if (metadata.image) {
    tags.push(
      metaProperty('og:image', metadata.image.url),
      metaProperty('og:image:width', String(metadata.image.width)),
      metaProperty('og:image:height', String(metadata.image.height)),
      metaProperty('og:image:alt', metadata.image.alt)
    )

    if (metadata.image.url.startsWith('https://')) {
      tags.push(metaProperty('og:image:secure_url', metadata.image.url))
    }

    if (metadata.image.type) tags.push(metaProperty('og:image:type', metadata.image.type))
  }

  if (metadata.article) {
    if (metadata.article.publishedTime) {
      tags.push(
        metaProperty('article:published_time', isoDateString(metadata.article.publishedTime, 'article.publishedTime'))
      )
    }

    if (metadata.article.modifiedTime) {
      tags.push(
        metaProperty('article:modified_time', isoDateString(metadata.article.modifiedTime, 'article.modifiedTime'))
      )
    }

    if (metadata.article.section) tags.push(metaProperty('article:section', metadata.article.section))

    for (const author of metadata.article.authors ?? []) tags.push(metaProperty('article:author', author))

    for (const tag of metadata.article.tags ?? []) tags.push(metaProperty('article:tag', tag))
  }

  tags.push(
    metaName('twitter:card', metadata.twitter.card),
    metaName('twitter:url', metadata.canonical),
    metaName('twitter:title', socialTitle),
    metaName('twitter:description', socialDescription)
  )

  if (metadata.twitter.site) tags.push(metaName('twitter:site', metadata.twitter.site))

  if (metadata.twitter.creator) tags.push(metaName('twitter:creator', metadata.twitter.creator))

  if (metadata.image) {
    tags.push(metaName('twitter:image', metadata.image.url), metaName('twitter:image:alt', metadata.image.alt))
  }

  tags.push(...browserTags(options))

  return tags
}

export function createPageCard(page: PageMetadata, options?: PageCardOptions<PageCardData>): OgCard<PageCardData>
export function createPageCard<T>(
  page: PageMetadata,
  options: PageCardOptions<T> & { data: (page: PageMetadata) => T }
): OgCard<T>
export function createPageCard<T>(
  page: PageMetadata,
  options: PageCardOptions<T | PageCardData> = {}
): OgCard<T | PageCardData> {
  definePageMetadata(page)

  const data = options.data
    ? options.data(page)
    : { description: page.socialDescription ?? page.description, title: page.socialTitle ?? page.title }

  const height = options.height ?? page.image?.height
  const width = options.width ?? page.image?.width

  return {
    data,
    output: options.output ?? page.image?.output ?? pathnameOutput(page.pathname, options),
    ...(options.aliases ? { aliases: options.aliases } : {}),
    ...(height === undefined ? {} : { height }),
    ...(options.outputDirectory ? { outputDirectory: options.outputDirectory } : {}),
    route: {
      ...(page.image?.alt ? { alt: page.image.alt } : {}),
      description: page.description,
      pathname: page.pathname.split(/[?#]/u)[0] || '/',
      ...(page.schemaTypes?.length ? { schemaTypes: page.schemaTypes } : {}),
      title: page.title
    },
    ...(options.sources ? { sources: options.sources } : {}),
    ...(width === undefined ? {} : { width })
  }
}

export interface HeadTagOptions {
  /** Additional descriptors appended after generated metadata. */
  extra?: readonly MetadataTag[]
  /** Keep only title, description, robots, icons, and browser tags for noindex pages. */
  noindexPolicy?: 'all' | 'minimal'
  /** Project-specific policy hook applied before extra descriptors are appended. */
  transform?: (tags: readonly MetadataTag[]) => readonly MetadataTag[]
}

const minimalNames = new Set(['color-scheme', 'description', 'robots', 'theme-color'])
const minimalLinks = new Set(['apple-touch-icon', 'icon', 'manifest'])

/** Create the head descriptors a framework component renders, applying the shared component options. */
export const selectHeadTags = (
  page: PageMetadata,
  site: SiteMetadataOptions,
  { extra = [], noindexPolicy = 'all', transform }: HeadTagOptions = {}
): readonly MetadataTag[] => {
  const generated = createMetaTags(page, site)

  const selected =
    noindexPolicy === 'minimal' && page.robots?.index === false
      ? generated.filter(
          tag =>
            tag.tag === 'title' ||
            (tag.tag === 'meta' && minimalNames.has(tag.name ?? '')) ||
            (tag.tag === 'link' && minimalLinks.has(tag.rel))
        )
      : generated

  return [...(transform?.(selected) ?? selected), ...extra]
}
